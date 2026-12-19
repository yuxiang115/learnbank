import type { GradeResult, Question, RevealResult } from "../../types";

export interface ViewProps<Q extends Question = Question> {
  question: Q;
  answer: any;
  onChange: (answer: any) => void;
  /** Already submitted: inputs are frozen and show the grading. */
  locked: boolean;
  result: GradeResult | null;
  reveal: RevealResult | null;
}
