import { Component, type ReactNode } from "react";

interface State {
  error: Error | null;
}

/** Keeps one broken page from blanking the whole app: shows the error and a way to recover. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="page">
        <div className="alert error">这个页面出错了：{this.state.error.message}</div>
        <p className="q-note">题库或进度数据异常时会看到这条消息。可以先刷新；如果反复出现，把这段文字发给 code agent。</p>
        <div className="actions">
          <button type="button" className="btn primary" onClick={() => window.location.reload()}>
            刷新页面
          </button>
        </div>
      </div>
    );
  }
}
