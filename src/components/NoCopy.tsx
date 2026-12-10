import type { ReactNode } from "react";

/**
 * Membungkus blok konten soal (teks pertanyaan, cerita/bacaan, gambar) agar
 * tidak bisa disalin murid: seleksi teks dimatikan lewat CSS (.no-copy) dan
 * event copy/cut/menu-kontek/dragstart dicegah. Area jawaban (input, opsi)
 * sengaja TIDAK dibungkus agar murid tetap bisa mengetik & memilih jawaban.
 */
export default function NoCopy({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={className ? `no-copy ${className}` : "no-copy"}
      onCopy={(event) => event.preventDefault()}
      onCut={(event) => event.preventDefault()}
      onContextMenu={(event) => event.preventDefault()}
      onDragStart={(event) => event.preventDefault()}
    >
      {children}
    </div>
  );
}
