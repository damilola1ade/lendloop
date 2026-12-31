export const colors = [
  "#fad683",
  "#cce6da",
  "#f3c6aa",
  "#ded6f5",
  "#c7deed",
  "#f9d7d7",
  "#e4e7b9",
  "#bdded9",
  "#ebcbad",
];
export const pictures = [
  ["drill", "#f8edcf"],
  ["mower", "#e1eee2"],
  ["mixer", "#fbe6da"],
  ["tent", "#e1ecf5"],
  ["circular saw", "#e0eaf3"],
  ["ladder", "#f9eed1"],
  ["loppers", "#fae7df"],
  ["cooler", "#dfeee8"],
  ["vacuum", "#f6e6d7"],
  ["toolbox", "#fce6df"],
  ["blender", "#e1ecf6"],
  ["pressure washer", "#e2edee"],
  ["hammer", "#f7eccb"],
  ["wheelbarrow", "#e2eedb"],
  ["lantern", "#fae3d9"],
  ["jigsaw", "#faedc9"],
  ["sewing machine", "#e5eeee"],
  ["hose", "#e4efdf"],
] as const;
export function artwork(tool: { name: string }) {
  const i = pictures.findIndex(([pattern]) =>
    tool.name.toLowerCase().includes(pattern),
  );
  return i === -1 ? null : i;
}
