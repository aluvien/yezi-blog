"use client";
import { Search } from "lucide-react";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function LibrarySearchButton() {
  const router = useRouter();
  useEffect(() => {
    function search(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && !document.querySelector("dialog[open]")) {
        e.preventDefault();
        const input = document.getElementById("library-query");
        if (input) input.focus();
        else router.push("/admin/topics#library-query");
      }
    }
    window.addEventListener("keydown", search);
    return () => window.removeEventListener("keydown", search);
  }, [router]);
  return (
    <button
      type="button"
      aria-label="搜索资料库"
      title="搜索资料库（⌘ K）"
      className="admin-domain-chip"
      onClick={() => router.push("/admin/topics#library-query")}
    >
      <Search size={19} />
    </button>
  );
}
