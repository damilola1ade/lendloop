"use client";
import { useState, type ReactNode } from "react";
import Image from "next/image";

export function ProfilePhoto({
  src,
  className,
  fallback,
}: {
  src: string;
  className: string;
  fallback: ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) return fallback;
  return (
    <span className={className} aria-hidden="true">
      <Image
        src={src}
        alt=""
        width={39}
        height={39}
        unoptimized
        style={{ width: "100%", height: "100%", objectFit: "cover" }}
        onError={() => setFailed(true)}
      />
    </span>
  );
}
