export type VerdictResult = "pass" | "fail";

export type InlineFinding = {
  path: string;
  line: number;
  body: string;
};
