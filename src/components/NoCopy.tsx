import { useEffect, useRef, type ReactNode } from "react";

/**
 * Membungkus konten soal murid (label nomor/format, cerita/bacaan, gambar,
 * teks pertanyaan, dan teks jawaban pilihan) agar tidak bisa diblok/dicopy:
 * CSS .no-copy mematikan seleksi, dan listener native mencegah selectstart,
 * copy, cut, contextmenu, serta dragstart di seluruh subtree.
 *
 * Pengecualian: jawaban ber-input teks (jawaban singkat, isian, angka,
 * uraian) tetap bisa diketik dan diblok/copy — diatur lewat CSS
 * `.no-copy .allow-copy` di index.css. Jangan tambahkan allow-copy ke
 * teks soal/opsi.
 */
export default function NoCopy({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const blockSelect = (event: Event) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, .allow-copy")) return;
      event.preventDefault();
    };
    const blockCopy = (event: Event) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, .allow-copy")) return;
      event.preventDefault();
    };
    el.addEventListener("selectstart", blockSelect);
    el.addEventListener("copy", blockCopy);
    el.addEventListener("cut", blockCopy);
    el.addEventListener("contextmenu", blockCopy);
    el.addEventListener("dragstart", blockCopy);
    return () => {
      el.removeEventListener("selectstart", blockSelect);
      el.removeEventListener("copy", blockCopy);
      el.removeEventListener("cut", blockCopy);
      el.removeEventListener("contextmenu", blockCopy);
      el.removeEventListener("dragstart", blockCopy);
    };
  }, []);

  return (
    <div
      ref={ref}
      className={className ? `no-copy ${className}` : "no-copy"}
      onCopy={(event) => {
        if ((event.target as HTMLElement).closest("input, textarea, select, .allow-copy")) return;
        event.preventDefault();
      }}
      onCut={(event) => {
        if ((event.target as HTMLElement).closest("input, textarea, select, .allow-copy")) return;
        event.preventDefault();
      }}
      onContextMenu={(event) => event.preventDefault()}
      onDragStart={(event) => event.preventDefault()}
    >
      {children}
    </div>
  );
}
