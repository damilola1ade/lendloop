export function profileName(...values: (string | null | undefined)[]) {
  for (const value of values) {
    const name = value
      ?.replace(/[\u0000-\u001f\u007f<>]/g, "")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 100);
    if (name) return name;
  }
  return "Neighbor";
}
