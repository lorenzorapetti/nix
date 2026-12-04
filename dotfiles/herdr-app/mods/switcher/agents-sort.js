// The sidebar's agents sort, the shared "agents.sort", and the Agents tab's
// view: by priority, or by space ("grouped", the sidebar's word). Pure.

export const BY_PRIORITY = "priority";
export const BY_SPACE = "grouped";

/** The sort a shared value stands for: by space, else by priority. */
export const sortOf = (value) => (value === BY_SPACE ? BY_SPACE : BY_PRIORITY);

/** The sort ctrl-e gives: the other one. */
export const otherSort = (sort) => (sort === BY_SPACE ? BY_PRIORITY : BY_SPACE);
