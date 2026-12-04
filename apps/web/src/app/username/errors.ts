// Fixed text per refusal of a username: the query string picks which, never what it
// says. A server module: home reads it, and only the chosen text goes to the card.
export const USERNAME_ERRORS: Record<string, string> = {
  taken: "That username is taken. Try another.",
  format: "3 to 20 letters a–z, digits or _.",
  reserved: "That username is kept for Interval. Try another.",
};
