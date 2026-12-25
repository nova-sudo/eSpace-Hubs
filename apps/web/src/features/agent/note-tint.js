/**
 * A note's colour. An answer takes one of the calm tints in turn, only for
 * variety. The other two keep what they mean everywhere in the app: lemon
 * waits for the person, peach went wrong.
 */

const CALM = ["sky", "mint", "lav"];
const STATES = { waiting: "lemon", error: "peach" };

export const tintOf = (index) => CALM[index % CALM.length];

export const noteTint = (status, calm) => STATES[status] ?? calm;
