// The strength tags from hal_md's docs/tags.md. A person is on one list at most.
export const LISTS = [
  { tag: "alist", letter: "A", meaning: "Strong connection. You'd refer them without hesitation." },
  { tag: "blist", letter: "B", meaning: "Good connection. You'd help them out and refer them." },
  { tag: "clist", letter: "C", meaning: "OK connection. You'd contact them and might refer them." },
  { tag: "dlist", letter: "D", meaning: "Some connection. A past colleague, or someone you met once." },
  { tag: "elist", letter: "E", meaning: "No direct connection, but someone could introduce you." },
  { tag: "flist", letter: "F", meaning: "Bad connection, or you don't want one. You wouldn't refer them." },
];
export const isList = (tag: string): boolean => LISTS.some((list) => list.tag === tag);
