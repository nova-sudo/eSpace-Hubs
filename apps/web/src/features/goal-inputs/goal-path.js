/** A goal's own page, without the hub prefix: `/[hub]/goals/<id>`. */
export const goalPath = (goalId) => `/goals/${encodeURIComponent(goalId)}`;
