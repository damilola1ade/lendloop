import { ProfilePhoto } from "./profile-photo";
import type { ReactNode } from "react";
import {
  BadgeCheck,
  Drill,
  HandPlatter,
  Hammer,
  Layers3,
  Shovel,
  Tent,
} from "lucide-react";
import { Badge } from "./ui/badge";
import { colors, pictures, artwork } from "@/lib/art";
import type { Listing } from "../../shared/domain";
type Category = Listing["category"];
export const categoryIcons = {
  "Power tools": Drill,
  Kitchen: HandPlatter,
  Camping: Tent,
  "Hand tools": Hammer,
  Garden: Shovel,
  Other: Layers3,
};
function sprite(n: number) {
  return {
    backgroundPosition:
      (n % 3) * 50 + "% " + Math.floor((n % 9) / 3) * 50 + "%",
  };
}
export function Face({
  id,
  imageUrl,
  className = "",
}: {
  id: number;
  imageUrl?: string;
  className?: string;
}) {
  const fallback = (
    <span
      className={"face " + className}
      aria-hidden="true"
      style={{ backgroundColor: colors[id % colors.length] }}
    >
      <i style={sprite(id)} />
    </span>
  );
  return imageUrl ? (
    <ProfilePhoto
      key={imageUrl}
      src={imageUrl}
      className={"face " + className}
      fallback={fallback}
    />
  ) : (
    fallback
  );
}
export function Person({
  alias,
  avatar,
  imageUrl,
  trusted,
  full = false,
}: {
  alias: string;
  avatar: number;
  imageUrl?: string;
  trusted?: boolean;
  full?: boolean;
}) {
  return (
    <span className="person">
      <Face id={avatar} imageUrl={imageUrl} />
      <span>{alias}</span>
      {trusted && (
        <span className="trustmark" title="Trusted Lender">
          <BadgeCheck size={16} aria-hidden="true" />
          <span className={full ? "" : "sr-only"}>Trusted Lender</span>
        </span>
      )}
    </span>
  );
}
export function Art({
  tool,
  children,
  className = "",
}: {
  tool: { name: string; category: Category };
  children?: ReactNode;
  className?: string;
}) {
  const i = artwork(tool),
    Icon = categoryIcons[tool.category];
  return (
    <span
      className={"picture " + className}
      style={{ backgroundColor: i === null ? "#f3efe4" : pictures[i][1] }}
    >
      {i === null ? (
        <Icon size="44%" strokeWidth={1.25} aria-hidden />
      ) : (
        <span
          aria-hidden="true"
          className={"print " + (i > 8 ? "second" : "")}
          style={sprite(i)}
        />
      )}{" "}
      {children}
    </span>
  );
}
export function Status({ value }: { value: string }) {
  return (
    <Badge variant="secondary" className="status" data-kind={value}>
      <i />
      {value}
    </Badge>
  );
}
export function Logo() {
  return (
    <span className="logo">
      <span className="link-mark" aria-hidden>
        <i />
        <i />
      </span>
      LendLoop
    </span>
  );
}
