// The strength tags from hal_md's docs/tags.md. A person is on one list at most.
export const LISTS = [
  { tag: "alist", letter: "A", meaning: "Strong connection. You'd help them instantly and vice-versa." },
  { tag: "blist", letter: "B", meaning: "Good connection. You'd help and refer them." },
  { tag: "clist", letter: "C", meaning: "OK connection. You'd contact them and they will likely respond." },
  { tag: "dlist", letter: "D", meaning: "Some connection, like a past colleague or distant relative." },
  { tag: "elist", letter: "E", meaning: "No connection yet or someone you know of." },
  { tag: "flist", letter: "F", meaning: "Not someone you want to connect or stay in touch with." },
];
export const isList = (tag: string): boolean => LISTS.some((list) => list.tag === tag);
