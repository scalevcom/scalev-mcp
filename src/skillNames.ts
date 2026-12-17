// API tags still use "Landing Pages". The public skills mirror updates independently.
export function canonicalSkillName(name: string) {
  return name === "scalev-landing-pages" ? "scalev-pages" : name;
}
