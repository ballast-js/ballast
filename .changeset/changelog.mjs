import github from "@changesets/changelog-github";

// The usual GitHub changelog, except that the maintainer isn't thanked in their own changelog. Anyone else still is.
const OWN_THANKS = / Thanks \[@nbudin\]\([^)]*\)!/i;

export default {
  ...github,
  async getReleaseLine(...args) {
    return (await github.getReleaseLine(...args)).replace(OWN_THANKS, "");
  },
};
