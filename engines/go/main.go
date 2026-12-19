// Command go-engine is LearnBank's in-browser Go engine: the Yaegi interpreter compiled to WebAssembly.
//
// The page (or worker) calls:
//
//	__learnbankGo.run(userSrc, harnessSrc, stdin)
//	    -> Promise<{ stdout, stderr, error, errorKind, exitCode }>
//
// userSrc is a complete "package main" program, or just the learner's functions when a harness is given.
// harnessSrc is a hidden "package main" source that defines func main(). Pass "" for no harness.
//
// Yaegi executes func main() itself as soon as a "package main" source that defines it is evaluated,
// so main is never called explicitly here.
//
// Build (see scripts/build-go-engine.mjs):
//
//	GOOS=js GOARCH=wasm go build -ldflags="-s -w" -o web/public/go/yaegi.wasm ./engines/go
package main

import (
	"bytes"
	"errors"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"io"
	"os"
	"reflect"
	"regexp"
	"strconv"
	"strings"
	"syscall/js"

	"github.com/traefik/yaegi/interp"
	"github.com/traefik/yaegi/stdlib"
)

const (
	engineVersion = "Yaegi v0.16.3（Go 解释器）"
	maxOutput     = 1 << 20
)

type result struct {
	Stdout    string
	Stderr    string
	Error     string
	ErrorKind string // "", "compile" or "runtime"
	ExitCode  int
}

// engineStream stands in for *os.File in interpreted code: os.Stdin, os.Stdout and os.Stderr.
// The js/wasm runtime has no real files or pipes, so the three streams are backed by memory.
type engineStream struct {
	r    io.Reader
	w    io.Writer
	name string
}

func (s *engineStream) Read(p []byte) (int, error) {
	if s.r == nil {
		return 0, io.EOF
	}
	return s.r.Read(p)
}

func (s *engineStream) Write(p []byte) (int, error) {
	if s.w == nil {
		return len(p), nil
	}
	return s.w.Write(p)
}

func (s *engineStream) WriteString(str string) (int, error) { return s.Write([]byte(str)) }
func (s *engineStream) Close() error                        { return nil }
func (s *engineStream) Sync() error                         { return nil }
func (s *engineStream) Name() string                        { return s.name }
func (s *engineStream) Fd() uintptr                         { return 0 }
func (s *engineStream) Stat() (os.FileInfo, error)          { return nil, os.ErrInvalid }

// cappedBuffer collects output up to a limit and then silently drops the rest.
type cappedBuffer struct {
	buf       bytes.Buffer
	limit     int
	truncated bool
}

func (c *cappedBuffer) Write(p []byte) (int, error) {
	room := c.limit - c.buf.Len()
	if room <= 0 {
		c.truncated = true
		return len(p), nil
	}
	if len(p) > room {
		c.buf.Write(p[:room])
		c.truncated = true
		return len(p), nil
	}
	return c.buf.Write(p)
}

func (c *cappedBuffer) String() string {
	s := c.buf.String()
	if c.truncated {
		s += "\n…（输出超过 1MB，已截断）"
	}
	return s
}

// The interpreter reads these variables every time interpreted code mentions os.Stdin / os.Stdout / os.Stderr.
var (
	streamStdin  *engineStream
	streamStdout *engineStream
	streamStderr *engineStream
)

var (
	exitRe    = regexp.MustCompile(`^os\.Exit\((\d+)\)`)
	posRe     = regexp.MustCompile(`^(\d+:\d+:)`)
	streamSym = interp.Exports{
		"os/os": {
			"Stdin":  reflect.ValueOf(&streamStdin).Elem(),
			"Stdout": reflect.ValueOf(&streamStdout).Elem(),
			"Stderr": reflect.ValueOf(&streamStderr).Elem(),
		},
	}
)

func main() {
	api := js.Global().Get("Object").New()
	api.Set("version", engineVersion)
	api.Set("run", js.FuncOf(run))
	js.Global().Set("__learnbankGo", api)
	select {}
}

func run(_ js.Value, args []js.Value) any {
	userSrc, harnessSrc, stdin := "", "", ""
	if len(args) > 0 {
		userSrc = args[0].String()
	}
	if len(args) > 1 {
		harnessSrc = args[1].String()
	}
	if len(args) > 2 {
		stdin = args[2].String()
	}
	handler := js.FuncOf(func(_ js.Value, promiseArgs []js.Value) any {
		resolve, reject := promiseArgs[0], promiseArgs[1]
		defer func() {
			if r := recover(); r != nil {
				reject.Invoke(js.ValueOf(fmt.Sprintf("Go 引擎内部错误：%v", r)))
			}
		}()
		res := execute(userSrc, harnessSrc, stdin)
		resolve.Invoke(js.ValueOf(map[string]any{
			"stdout":    res.Stdout,
			"stderr":    res.Stderr,
			"error":     res.Error,
			"errorKind": res.ErrorKind,
			"exitCode":  res.ExitCode,
		}))
		return nil
	})
	return js.Global().Get("Promise").New(handler)
}

// execute runs one program in a fresh interpreter, capturing stdin, stdout and stderr in memory.
func execute(userSrc, harnessSrc, stdin string) (res result) {
	in := strings.NewReader(stdin)
	out := &cappedBuffer{limit: maxOutput}
	errOut := &cappedBuffer{limit: maxOutput}
	streamStdin = &engineStream{r: in, name: "/dev/stdin"}
	streamStdout = &engineStream{w: out, name: "/dev/stdout"}
	streamStderr = &engineStream{w: errOut, name: "/dev/stderr"}
	defer func() {
		streamStdin, streamStdout, streamStderr = nil, nil, nil
		res.Stdout = out.String()
		res.Stderr = errOut.String()
	}()

	i := interp.New(interp.Options{Stdin: in, Stdout: out, Stderr: errOut, Args: []string{"main.go"}})
	i.Use(stdlib.Symbols)
	i.Use(streamSym)

	userHasMain := declaresMain(userSrc)
	if harnessSrc != "" && userHasMain {
		fail(&res, "compile", 1, "solution.go: 有 harness 时不要定义 func main()（harness 里已经有 main），请只保留需要实现的函数")
		return
	}
	if _, err := i.Eval(userSrc); err != nil {
		classify(&res, err, "solution.go")
		return
	}
	if harnessSrc != "" {
		if _, err := i.Eval(harnessSrc); err != nil {
			classify(&res, err, "harness.go")
		}
		return
	}
	if !userHasMain {
		fail(&res, "compile", 1, "solution.go: 程序没有定义 func main()；没有 harness 时，代码必须是完整的可执行程序")
	}
	return
}

// declaresMain reports whether src is a "package main" file with a func main.
func declaresMain(src string) bool {
	file, err := parser.ParseFile(token.NewFileSet(), "solution.go", src, 0)
	if err != nil || file.Name.Name != "main" {
		return false
	}
	for _, decl := range file.Decls {
		if fn, ok := decl.(*ast.FuncDecl); ok && fn.Recv == nil && fn.Name.Name == "main" {
			return true
		}
	}
	return false
}

// classify turns an evaluation error into a compile error, a runtime panic, or an os.Exit code.
func classify(res *result, err error, name string) {
	if m := exitRe.FindStringSubmatch(strings.TrimSpace(err.Error())); m != nil {
		code, _ := strconv.Atoi(m[1])
		res.ExitCode = code
		return
	}
	var p interp.Panic
	if errors.As(err, &p) {
		fail(res, "runtime", 2, "panic: %v", withFile(err, name))
		return
	}
	fail(res, "compile", 1, "%v", withFile(err, name))
}

func fail(res *result, kind string, code int, format string, a ...any) {
	res.Error = fmt.Sprintf(format, a...)
	res.ErrorKind = kind
	res.ExitCode = code
}

// withFile prefixes positions in an error message with the file name the learner sees.
func withFile(err error, name string) error {
	msg := strings.TrimPrefix(err.Error(), "_.go:")
	if loc := posRe.FindString(msg); loc != "" {
		// Yaegi reports "line:col: message"; make it "file:line:col: message".
		return fmt.Errorf("%s:%s%s", name, loc, msg[len(loc):])
	}
	return fmt.Errorf("%s: %s", name, msg)
}
