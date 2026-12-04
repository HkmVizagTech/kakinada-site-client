// Teams students are placed in at their first gate scan, rotating in this order per gender.
// Keep in sync with TEAMS_BY_GENDER in the server (src/vanabhojanam/constants.js).
export const TEAMS_BY_GENDER = {
  Male: ["Krishna", "Balaram", "Nitai", "Gauranga"],
  Female: ["Radha", "Lakshmi", "Rukmini", "Tulasi"],
} as const;

/** Team filter value for people who have not been given a team yet (teams are given at the gate scan). */
export const NO_TEAM = "__none__";
export const matchesTeam = (c: any, team: string) => !team || (team === NO_TEAM ? !c.team : c.team === team);
