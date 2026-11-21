/** All framework knowledge lives behind this. The parser only calls `classify`. */
export type FrameworkAdapter = {
  name: string;
  classify(path: string): string | null;
};

export const fallbackAdapter: FrameworkAdapter = {
  name: "none",
  classify: () => null,
};
