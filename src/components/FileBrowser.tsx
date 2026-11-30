"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { format } from "date-fns";
import dynamic from "next/dynamic";
import {
  Folder,
  FileText,
  FileCode,
  FileJson,
  Image,
  File,
  Loader2,
  AlertCircle,
  FolderOpen,
  Upload,
  Download,
  Trash2,
  FolderPlus,
  FilePlus,
  X,
  Save,
  Eye,
  Code2,
  RefreshCw,
  MoreVertical,
  Pencil,
  Search,
  EyeOff,
} from "lucide-react";
import { FilePreview } from "./FilePreview";

// Lazy-load Monaco editor to avoid SSR issues
const MonacoEditor = dynamic(() => import("@monaco-editor/react"), { ssr: false });

interface FileEntry {
  name: string;
  type: "file" | "folder";
  size: number;
  modified: string;
}

interface FileBrowserProps {
  workspace: string;
  path: string;
  onNavigate: (path: string) => void;
  viewMode?: "grid" | "list";
  /** Absolute path of the workspace root, used to show each file's full path. */
  rootPath?: string;
}

interface SearchHit {
  path: string; // relative to workspace root
  name: string;
  type: "file" | "folder";
  nameMatch: boolean;
  matches: { line: number; text: string }[];
}

interface SearchResponse {
  query: string;
  mode: "name" | "content";
  results: SearchHit[];
  truncated: boolean;
  timedOut: boolean;
  limit: number;
}

/** Wrap case-insensitive occurrences of `query` in <mark>. */
function highlight(text: string, query: string) {
  if (!query) return text;
  const lower = text.toLowerCase();
  const needle = query.toLowerCase();
  const parts: React.ReactNode[] = [];
  let from = 0;
  let idx = lower.indexOf(needle);
  while (idx >= 0) {
    if (idx > from) parts.push(text.slice(from, idx));
    parts.push(
      <mark key={idx} style={{ background: "rgba(245,158,11,0.35)", color: "inherit", borderRadius: "2px" }}>
        {text.slice(idx, idx + needle.length)}
      </mark>,
    );
    from = idx + needle.length;
    idx = lower.indexOf(needle, from);
  }
  if (from < text.length) parts.push(text.slice(from));
  return parts;
}

function joinFullPath(rootPath: string | undefined, relPath: string): string | undefined {
  if (!rootPath) return undefined;
  return `${rootPath.replace(/\/+$/, "")}/${relPath}`;
}

function getFileIcon(name: string, type: string) {
  if (type === "folder") return Folder;
  const ext = name.split(".").pop()?.toLowerCase() || "";
  if (["ts", "tsx", "js", "jsx", "py", "sh", "bash"].includes(ext)) return FileCode;
  if (["json", "yaml", "yml", "toml"].includes(ext)) return FileJson;
  if (["png", "jpg", "jpeg", "gif", "webp", "svg", "ico"].includes(ext)) return Image;
  if (["md", "mdx", "txt", "log"].includes(ext)) return FileText;
  return File;
}

function getFileColor(name: string, type: string): string {
  if (type === "folder") return "#F59E0B";
  const ext = name.split(".").pop()?.toLowerCase() || "";
  if (["ts", "tsx"].includes(ext)) return "#60A5FA";
  if (["js", "jsx"].includes(ext)) return "#FCD34D";
  if (["json"].includes(ext)) return "#4ADE80";
  if (["py"].includes(ext)) return "#93C5FD";
  if (["md", "mdx"].includes(ext)) return "var(--text-secondary)";
  if (["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext)) return "#C084FC";
  return "var(--text-secondary)";
}

function formatFileSize(bytes: number): string {
  if (bytes === 0) return "—";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(i > 0 ? 1 : 0)} ${units[i]}`;
}

function getMonacoLanguage(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() || "";
  const map: Record<string, string> = {
    ts: "typescript", tsx: "typescript", js: "javascript", jsx: "javascript",
    json: "json", md: "markdown", mdx: "markdown", py: "python",
    sh: "shell", bash: "shell", yaml: "yaml", yml: "yaml",
    toml: "toml", css: "css", html: "html", sql: "sql",
    txt: "plaintext", log: "plaintext",
  };
  return map[ext] || "plaintext";
}

function isEditable(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase() || "";
  const editableExts = ["ts", "tsx", "js", "jsx", "json", "md", "mdx", "txt", "py", "sh", "yaml", "yml", "toml", "css", "html", "sql", "log", "env"];
  return editableExts.includes(ext) || !name.includes(".");
}

function isTranslatable(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase() || "";
  return ["md", "mdx", "txt"].includes(ext);
}

// ─── Monaco Editor Modal ───────────────────────────────────────────────────────
interface EditorModalProps {
  workspace: string;
  filePath: string;
  fileName: string;
  fullPath?: string;
  onClose: () => void;
}

function EditorModal({ workspace, filePath, fileName, fullPath, onClose }: EditorModalProps) {
  const [content, setContent] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"edit" | "preview">("edit");
  const [lang, setLang] = useState<"en" | "ko">("en");
  const [translation, setTranslation] = useState<{ source: string; text: string } | null>(null);
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const canTranslate = isTranslatable(fileName);

  const showKorean = async () => {
    setLang("ko");
    setTranslateError(null);
    if (translation?.source === content) return;
    setTranslating(true);
    try {
      const res = await fetch("/api/files/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspace, path: filePath, content }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Translation failed");
      setTranslation({ source: content, text: data.translation });
    } catch (e) {
      setTranslateError(e instanceof Error ? e.message : "Translation failed");
      setLang("en");
    } finally {
      setTranslating(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    fetch(`/api/browse?workspace=${encodeURIComponent(workspace)}&path=${encodeURIComponent(filePath)}&content=true`)
      .then((r) => r.json())
      .then((data) => {
        setContent(data.content || "");
        setLoading(false);
      })
      .catch(() => {
        setError("Failed to load file");
        setLoading(false);
      });
  }, [workspace, filePath]);

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/files/write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspace, path: filePath, content }),
      });
      if (!res.ok) throw new Error("Save failed");
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch {
      setError("Failed to save file");
    } finally {
      setSaving(false);
    }
  };

  // Keyboard shortcut: Ctrl/Cmd+S to save
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        handleSave();
      }
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [content]);

  return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 1000,
      backgroundColor: "rgba(0,0,0,0.8)",
      display: "flex", alignItems: "center", justifyContent: "center",
      padding: "1rem",
    }}>
      <div style={{
        width: "95vw", maxWidth: "1200px", height: "90vh",
        backgroundColor: "var(--card)",
        borderRadius: "1rem",
        border: "1px solid var(--border)",
        display: "flex", flexDirection: "column",
        overflow: "hidden",
      }}>
        {/* Header */}
        <div style={{
          display: "flex", alignItems: "center", gap: "1rem",
          padding: "0.75rem 1rem",
          borderBottom: "1px solid var(--border)",
          flexShrink: 0,
        }}>
          <FileCode className="w-5 h-5" style={{ color: "var(--accent)" }} />
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "0.125rem" }}>
            <span style={{ color: "var(--text-primary)", fontFamily: "monospace", fontSize: "0.9rem" }}>
              {fileName}
            </span>
            <span
              title={fullPath || filePath}
              style={{ color: "var(--text-muted)", fontFamily: "monospace", fontSize: "0.72rem", wordBreak: "break-all", userSelect: "all" }}
            >
              {fullPath || filePath}
            </span>
          </div>

          {/* View mode toggle */}
          <div style={{ display: "flex", gap: "0.25rem" }}>
            <button
              onClick={() => setViewMode("edit")}
              style={{
                padding: "0.375rem 0.75rem", borderRadius: "0.375rem", fontSize: "0.75rem",
                backgroundColor: viewMode === "edit" ? "var(--accent)" : "var(--card-elevated)",
                color: viewMode === "edit" ? "#000" : "var(--text-secondary)",
                border: "none", cursor: "pointer", display: "flex", alignItems: "center", gap: "0.25rem",
              }}
            >
              <Code2 className="w-3.5 h-3.5" /> Edit
            </button>
            <button
              onClick={() => setViewMode("preview")}
              style={{
                padding: "0.375rem 0.75rem", borderRadius: "0.375rem", fontSize: "0.75rem",
                backgroundColor: viewMode === "preview" ? "var(--accent)" : "var(--card-elevated)",
                color: viewMode === "preview" ? "#000" : "var(--text-secondary)",
                border: "none", cursor: "pointer", display: "flex", alignItems: "center", gap: "0.25rem",
              }}
            >
              <Eye className="w-3.5 h-3.5" /> Preview
            </button>
          </div>

          {/* 한/영 toggle (preview only) */}
          {viewMode === "preview" && canTranslate && (
            <div style={{ display: "flex", gap: "0.25rem" }} title="영어 문서를 한국어로 번역해서 봅니다 (OpenRouter로 전송)">
              <button
                onClick={() => setLang("en")}
                disabled={translating}
                style={{
                  padding: "0.375rem 0.6rem", borderRadius: "0.375rem", fontSize: "0.75rem",
                  backgroundColor: lang === "en" ? "var(--accent)" : "var(--card-elevated)",
                  color: lang === "en" ? "#000" : "var(--text-secondary)",
                  border: "none", cursor: translating ? "not-allowed" : "pointer",
                }}
              >
                영
              </button>
              <button
                onClick={showKorean}
                disabled={translating}
                style={{
                  padding: "0.375rem 0.6rem", borderRadius: "0.375rem", fontSize: "0.75rem",
                  backgroundColor: lang === "ko" ? "var(--accent)" : "var(--card-elevated)",
                  color: lang === "ko" ? "#000" : "var(--text-secondary)",
                  border: "none", cursor: translating ? "not-allowed" : "pointer",
                  display: "flex", alignItems: "center", gap: "0.25rem",
                }}
              >
                {translating && <Loader2 className="w-3 h-3 animate-spin" />}
                한
              </button>
            </div>
          )}

          <button
            onClick={handleSave}
            disabled={saving}
            style={{
              display: "flex", alignItems: "center", gap: "0.5rem",
              padding: "0.5rem 1rem", borderRadius: "0.5rem",
              backgroundColor: saved ? "var(--success)" : "var(--accent)",
              color: "#000", border: "none", cursor: saving ? "not-allowed" : "pointer",
              fontWeight: 600, fontSize: "0.875rem", opacity: saving ? 0.7 : 1,
            }}
          >
            <Save className="w-4 h-4" />
            {saved ? "Saved!" : saving ? "Saving..." : "Save"}
          </button>

          <button
            onClick={onClose}
            style={{ padding: "0.5rem", borderRadius: "0.5rem", border: "none", cursor: "pointer", backgroundColor: "var(--card-elevated)", color: "var(--text-secondary)" }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Error bar */}
        {(error || translateError) && (
          <div style={{ padding: "0.5rem 1rem", backgroundColor: "rgba(239,68,68,0.1)", color: "var(--error)", fontSize: "0.875rem" }}>
            {error || translateError}
          </div>
        )}

        {viewMode === "preview" && lang === "ko" && translation && !translating && (
          <div style={{ padding: "0.375rem 1rem", backgroundColor: "var(--card-elevated)", color: "var(--text-muted)", fontSize: "0.75rem", borderBottom: "1px solid var(--border)" }}>
            기계 번역본입니다 — 파일에는 저장되지 않습니다.
            {translation.source !== content && " 원문이 수정돼서 이전 번역입니다. 다시 '한'을 누르면 새로 번역합니다."}
          </div>
        )}

        {/* Editor */}
        <div style={{ flex: 1, overflow: "hidden" }}>
          {loading ? (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%" }}>
              <Loader2 className="w-8 h-8 animate-spin" style={{ color: "var(--accent)" }} />
            </div>
          ) : viewMode === "edit" ? (
            <MonacoEditor
              value={content}
              onChange={(val) => setContent(val || "")}
              language={getMonacoLanguage(fileName)}
              theme="vs-dark"
              options={{
                fontSize: 14,
                minimap: { enabled: false },
                wordWrap: "on",
                scrollBeyondLastLine: false,
                lineNumbers: "on",
                renderWhitespace: "selection",
                tabSize: 2,
                automaticLayout: true,
              }}
            />
          ) : (
            <div style={{ height: "100%", overflow: "auto", padding: "1.5rem" }}>
              {translating ? (
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", color: "var(--text-muted)", fontSize: "0.875rem" }}>
                  <Loader2 className="w-4 h-4 animate-spin" style={{ color: "var(--accent)" }} />
                  번역 중… (긴 문서는 수십 초 걸릴 수 있습니다)
                </div>
              ) : (
                <pre style={{ color: "var(--text-primary)", whiteSpace: "pre-wrap", fontFamily: "monospace", fontSize: "0.875rem" }}>
                  {lang === "ko" && translation ? translation.text : content}
                </pre>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Main FileBrowser Component ────────────────────────────────────────────────
export function FileBrowser({ workspace, path, onNavigate, viewMode = "list", rootPath }: FileBrowserProps) {
  const [items, setItems] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [previewFile, setPreviewFile] = useState<{ workspace: string; path: string; name: string } | null>(null);
  const [editorFile, setEditorFile] = useState<{ workspace: string; path: string; name: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<FileEntry | null>(null);
  const [newFolderName, setNewFolderName] = useState("");
  const [showNewFolder, setShowNewFolder] = useState(false);
  const [newFileName, setNewFileName] = useState("");
  const [showNewFile, setShowNewFile] = useState(false);
  const [actionMenu, setActionMenu] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<FileEntry | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showHidden, setShowHidden] = useState(false);

  // Restore the toggle after mount (avoids SSR hydration mismatch)
  useEffect(() => {
    try {
      setShowHidden(localStorage.getItem("fileBrowser.showHidden") === "1");
    } catch {}
  }, []);

  const toggleShowHidden = () => {
    setShowHidden((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("fileBrowser.showHidden", next ? "1" : "0");
      } catch {}
      return next;
    });
  };

  const loadItems = useCallback(() => {
    setLoading(true);
    setError(null);
    fetch(`/api/browse?workspace=${encodeURIComponent(workspace)}&path=${encodeURIComponent(path)}${showHidden ? "&showHidden=true" : ""}`)
      .then((res) => {
        if (!res.ok) throw new Error("Failed to load directory");
        return res.json();
      })
      .then((data) => {
        setItems(data.items || []);
        setLoading(false);
      })
      .catch((err) => {
        setError(err.message);
        setLoading(false);
      });
  }, [workspace, path, showHidden]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  // ── Folder search ──────────────────────────────────────────────────────────
  const [searchQuery, setSearchQuery] = useState("");
  const [searchMode, setSearchMode] = useState<"name" | "content">("name");
  const [searchResults, setSearchResults] = useState<SearchResponse | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // A search belongs to the folder it was run in.
  useEffect(() => {
    setSearchResults(null);
    setSearchError(null);
  }, [workspace, path]);

  const runSearch = async () => {
    const q = searchQuery.trim();
    if (!q) return;
    setSearching(true);
    setSearchError(null);
    try {
      const params = new URLSearchParams({ workspace, path, q, mode: searchMode });
      const res = await fetch(`/api/files/search?${params}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Search failed");
      setSearchResults({ ...data, query: q, mode: searchMode });
    } catch (e) {
      setSearchError(e instanceof Error ? e.message : "Search failed");
      setSearchResults(null);
    } finally {
      setSearching(false);
    }
  };

  const clearSearch = () => {
    setSearchResults(null);
    setSearchError(null);
  };

  const openSearchHit = (hit: SearchHit) => {
    if (hit.type === "folder") {
      onNavigate(hit.path);
    } else if (isEditable(hit.name)) {
      setEditorFile({ workspace, path: hit.path, name: hit.name });
    } else {
      setPreviewFile({ workspace, path: hit.path, name: hit.name });
    }
  };

  const relToCurrent = (p: string) => (path && p.startsWith(`${path}/`) ? p.slice(path.length + 1) : p);

  const handleItemClick = (item: FileEntry) => {
    if (item.type === "folder") {
      const newPath = path ? `${path}/${item.name}` : item.name;
      onNavigate(newPath);
    } else {
      const filePath = path ? `${path}/${item.name}` : item.name;
      if (isEditable(item.name)) {
        setEditorFile({ workspace, path: filePath, name: item.name });
      } else {
        setPreviewFile({ workspace, path: filePath, name: item.name });
      }
    }
  };

  // Upload handler
  const handleUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("workspace", workspace);
      formData.append("path", path);
      for (const file of Array.from(files)) {
        formData.append("files", file);
      }
      const res = await fetch("/api/files/upload", { method: "POST", body: formData });
      if (!res.ok) throw new Error("Upload failed");
      loadItems();
    } catch (e) {
      console.error("Upload error:", e);
    } finally {
      setUploading(false);
    }
  };

  // Download handler
  const handleDownload = (item: FileEntry) => {
    const filePath = path ? `${path}/${item.name}` : item.name;
    const url = `/api/files/download?workspace=${encodeURIComponent(workspace)}&path=${encodeURIComponent(filePath)}`;
    const a = document.createElement("a");
    a.href = url;
    a.download = item.name;
    a.click();
  };

  // Delete handler
  const handleDelete = async (item: FileEntry) => {
    const filePath = path ? `${path}/${item.name}` : item.name;
    try {
      const res = await fetch("/api/files/delete", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspace, path: filePath }),
      });
      if (!res.ok) {
        const data = await res.json();
        alert(data.error || "Delete failed");
      } else {
        loadItems();
      }
    } catch {
      alert("Delete failed");
    } finally {
      setConfirmDelete(null);
    }
  };

  // Rename folder
  const openRename = (item: FileEntry) => {
    setRenameTarget(item);
    setRenameValue(item.name);
    setRenameError(null);
  };

  const closeRename = () => {
    if (renaming) return;
    setRenameTarget(null);
    setRenameError(null);
  };

  const handleRename = async () => {
    if (!renameTarget) return;
    const nextName = renameValue.trim();
    if (!nextName || nextName === renameTarget.name) {
      closeRename();
      return;
    }
    setRenaming(true);
    setRenameError(null);
    try {
      const res = await fetch("/api/files/rename", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspace,
          path: path ? `${path}/${renameTarget.name}` : renameTarget.name,
          newName: nextName,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRenameError(data.error || "Rename failed");
        return;
      }
      setRenameTarget(null);
      loadItems();
    } catch {
      setRenameError("Rename failed");
    } finally {
      setRenaming(false);
    }
  };

  // Create folder
  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) return;
    try {
      await fetch("/api/files/mkdir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspace, path, name: newFolderName.trim() }),
      });
      setNewFolderName("");
      setShowNewFolder(false);
      loadItems();
    } catch {
      alert("Failed to create folder");
    }
  };

  // Create file
  const handleCreateFile = async () => {
    if (!newFileName.trim()) return;
    const filePath = path ? `${path}/${newFileName.trim()}` : newFileName.trim();
    try {
      await fetch("/api/files/write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspace, path: filePath, content: "" }),
      });
      setNewFileName("");
      setShowNewFile(false);
      loadItems();
      // Open editor immediately
      setEditorFile({ workspace, path: filePath, name: newFileName.trim() });
    } catch {
      alert("Failed to create file");
    }
  };

  // Drag and drop
  const handleDragOver = (e: React.DragEvent) => { e.preventDefault(); setDragging(true); };
  const handleDragLeave = () => setDragging(false);
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    handleUpload(e.dataTransfer.files);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-8 h-8 animate-spin" style={{ color: "var(--accent)" }} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center py-12" style={{ color: "var(--accent)" }}>
        <AlertCircle className="w-12 h-12 mb-4" />
        <p>{error}</p>
      </div>
    );
  }

  return (
    <>
      {/* Toolbar */}
      <div style={{
        display: "flex", alignItems: "center", gap: "0.5rem",
        padding: "0.5rem 1rem",
        borderBottom: "1px solid var(--border)",
        flexWrap: "wrap",
      }}>
        {/* Upload */}
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          title="Upload files"
          style={{
            display: "flex", alignItems: "center", gap: "0.375rem",
            padding: "0.375rem 0.75rem", borderRadius: "0.5rem",
            backgroundColor: "var(--card-elevated)", color: "var(--text-secondary)",
            border: "1px solid var(--border)", cursor: "pointer", fontSize: "0.8rem",
          }}
        >
          {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
          Upload
        </button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          style={{ display: "none" }}
          onChange={(e) => handleUpload(e.target.files)}
        />

        {/* New Folder */}
        <button
          onClick={() => setShowNewFolder(true)}
          title="New folder"
          style={{
            display: "flex", alignItems: "center", gap: "0.375rem",
            padding: "0.375rem 0.75rem", borderRadius: "0.5rem",
            backgroundColor: "var(--card-elevated)", color: "var(--text-secondary)",
            border: "1px solid var(--border)", cursor: "pointer", fontSize: "0.8rem",
          }}
        >
          <FolderPlus className="w-3.5 h-3.5" /> New Folder
        </button>

        {/* New File */}
        <button
          onClick={() => setShowNewFile(true)}
          title="New file"
          style={{
            display: "flex", alignItems: "center", gap: "0.375rem",
            padding: "0.375rem 0.75rem", borderRadius: "0.5rem",
            backgroundColor: "var(--card-elevated)", color: "var(--text-secondary)",
            border: "1px solid var(--border)", cursor: "pointer", fontSize: "0.8rem",
          }}
        >
          <FilePlus className="w-3.5 h-3.5" /> New File
        </button>

        {/* Show hidden files toggle */}
        <button
          onClick={toggleShowHidden}
          title={showHidden ? "숨김 파일 숨기기" : "숨김 파일 표시"}
          aria-pressed={showHidden}
          style={{
            display: "flex", alignItems: "center", gap: "0.375rem",
            padding: "0.375rem 0.75rem", borderRadius: "0.5rem",
            backgroundColor: showHidden ? "var(--accent)" : "var(--card-elevated)",
            color: showHidden ? "#000" : "var(--text-secondary)",
            border: "1px solid var(--border)", cursor: "pointer", fontSize: "0.8rem",
          }}
        >
          <span key={showHidden ? "on" : "off"} style={{ display: "inline-flex" }}>
            {showHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          </span>
          <span translate="no">숨김 파일</span>
        </button>

        {/* Folder search */}
        <form
          onSubmit={(e) => { e.preventDefault(); runSearch(); }}
          style={{ display: "flex", alignItems: "center", gap: "0.375rem", marginLeft: "auto", flexWrap: "wrap" }}
        >
          <div style={{
            display: "flex", alignItems: "center", gap: "0.375rem",
            padding: "0.25rem 0.5rem", borderRadius: "0.5rem",
            border: "1px solid var(--border)", backgroundColor: "var(--card-elevated)",
          }}>
            <Search className="w-3.5 h-3.5" style={{ color: "var(--text-muted)", flexShrink: 0 }} />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") { setSearchQuery(""); clearSearch(); } }}
              placeholder="이 폴더에서 검색"
              style={{ width: "11rem", background: "transparent", border: "none", outline: "none", color: "var(--text-primary)", fontSize: "0.8rem" }}
            />
          </div>
          <select
            value={searchMode}
            onChange={(e) => setSearchMode(e.target.value as "name" | "content")}
            title="검색 대상"
            style={{
              padding: "0.375rem 0.5rem", borderRadius: "0.5rem",
              border: "1px solid var(--border)", backgroundColor: "var(--card-elevated)",
              color: "var(--text-secondary)", fontSize: "0.8rem", cursor: "pointer",
            }}
          >
            <option value="name">파일명</option>
            <option value="content">파일명 + 내용</option>
          </select>
          <button
            type="submit"
            disabled={searching || !searchQuery.trim()}
            style={{
              display: "flex", alignItems: "center", gap: "0.375rem",
              padding: "0.375rem 0.75rem", borderRadius: "0.5rem",
              backgroundColor: "var(--accent)", color: "#000",
              border: "none", cursor: searching ? "not-allowed" : "pointer", fontSize: "0.8rem",
              opacity: searching || !searchQuery.trim() ? 0.6 : 1,
            }}
          >
            {searching && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            검색
          </button>
        </form>

        <button
          onClick={loadItems}
          title="Refresh"
          style={{
            display: "flex", alignItems: "center",
            padding: "0.375rem", borderRadius: "0.5rem",
            backgroundColor: "transparent", color: "var(--text-muted)",
            border: "none", cursor: "pointer",
          }}
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* New Folder input */}
      {showNewFolder && (
        <div style={{ display: "flex", gap: "0.5rem", padding: "0.75rem 1rem", borderBottom: "1px solid var(--border)", backgroundColor: "var(--card-elevated)" }}>
          <Folder className="w-4 h-4 mt-1.5" style={{ color: "#F59E0B", flexShrink: 0 }} />
          <input
            autoFocus
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") handleCreateFolder(); if (e.key === "Escape") setShowNewFolder(false); }}
            placeholder="Folder name..."
            style={{ flex: 1, background: "transparent", border: "none", outline: "none", color: "var(--text-primary)", fontSize: "0.9rem" }}
          />
          <button onClick={handleCreateFolder} style={{ padding: "0.25rem 0.75rem", borderRadius: "0.375rem", background: "var(--accent)", color: "#000", border: "none", cursor: "pointer", fontSize: "0.8rem" }}>Create</button>
          <button onClick={() => setShowNewFolder(false)} style={{ padding: "0.25rem", borderRadius: "0.375rem", background: "none", color: "var(--text-muted)", border: "none", cursor: "pointer" }}><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* New File input */}
      {showNewFile && (
        <div style={{ display: "flex", gap: "0.5rem", padding: "0.75rem 1rem", borderBottom: "1px solid var(--border)", backgroundColor: "var(--card-elevated)" }}>
          <File className="w-4 h-4 mt-1.5" style={{ color: "var(--text-secondary)", flexShrink: 0 }} />
          <input
            autoFocus
            value={newFileName}
            onChange={(e) => setNewFileName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") handleCreateFile(); if (e.key === "Escape") setShowNewFile(false); }}
            placeholder="filename.ts"
            style={{ flex: 1, background: "transparent", border: "none", outline: "none", color: "var(--text-primary)", fontSize: "0.9rem" }}
          />
          <button onClick={handleCreateFile} style={{ padding: "0.25rem 0.75rem", borderRadius: "0.375rem", background: "var(--accent)", color: "#000", border: "none", cursor: "pointer", fontSize: "0.8rem" }}>Create</button>
          <button onClick={() => setShowNewFile(false)} style={{ padding: "0.25rem", borderRadius: "0.375rem", background: "none", color: "var(--text-muted)", border: "none", cursor: "pointer" }}><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Drop zone */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        style={{
          flex: 1,
          outline: dragging ? "2px dashed var(--accent)" : "none",
          outlineOffset: "-2px",
          transition: "outline 0.2s",
          minHeight: "100px",
        }}
      >
        {searchError && (
          <div style={{ padding: "0.5rem 1rem", backgroundColor: "rgba(239,68,68,0.1)", color: "var(--error)", fontSize: "0.85rem" }}>
            {searchError}
          </div>
        )}

        {/* Search results */}
        {searchResults && !dragging && (
          <div>
            <div style={{
              display: "flex", alignItems: "center", gap: "0.5rem",
              padding: "0.5rem 1rem", borderBottom: "1px solid var(--border)",
              fontSize: "0.8rem", color: "var(--text-secondary)", backgroundColor: "var(--background)",
            }}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <strong style={{ color: "var(--text-primary)" }}>&lsquo;{searchResults.query}&rsquo;</strong>
                {" "}{searchResults.mode === "content" ? "파일명 + 내용" : "파일명"} 검색 결과 {searchResults.results.length}건
                {searchResults.truncated && ` (상위 ${searchResults.limit}건까지만 표시 — 검색어를 좁혀보세요)`}
                {searchResults.timedOut && " (시간 초과로 일부만 검색됨)"}
              </span>
              <button
                onClick={clearSearch}
                title="검색 닫기"
                style={{ display: "flex", alignItems: "center", gap: "0.25rem", padding: "0.25rem 0.5rem", borderRadius: "0.375rem", background: "var(--card-elevated)", color: "var(--text-secondary)", border: "none", cursor: "pointer", fontSize: "0.75rem" }}
              >
                <X className="w-3.5 h-3.5" /> 닫기
              </button>
            </div>

            {searchResults.results.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12" style={{ color: "var(--text-secondary)" }}>
                <Search className="w-12 h-12 mb-4 opacity-50" />
                <p>일치하는 항목이 없습니다</p>
              </div>
            ) : (
              searchResults.results.map((hit) => {
                const Icon = getFileIcon(hit.name, hit.type);
                return (
                  <div
                    key={hit.path}
                    onClick={() => openSearchHit(hit)}
                    className="cursor-pointer"
                    style={{ padding: "0.5rem 1rem", borderBottom: "1px solid var(--border)" }}
                    onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = "var(--background)"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = "transparent"; }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", minWidth: 0 }}>
                      <Icon className="w-4 h-4 shrink-0" style={{ color: getFileColor(hit.name, hit.type) }} />
                      <span style={{ color: "var(--text-primary)", fontSize: "0.875rem", wordBreak: "break-all" }}>
                        {highlight(relToCurrent(hit.path), searchResults.query)}
                      </span>
                    </div>
                    {hit.matches.map((m) => (
                      <div
                        key={m.line}
                        style={{ display: "flex", gap: "0.5rem", marginTop: "0.25rem", paddingLeft: "1.5rem", fontFamily: "monospace", fontSize: "0.75rem", color: "var(--text-secondary)" }}
                      >
                        <span style={{ color: "var(--text-muted)", minWidth: "2.5rem", textAlign: "right", flexShrink: 0 }}>{m.line}</span>
                        <span style={{ whiteSpace: "pre-wrap", wordBreak: "break-all" }}>{highlight(m.text, searchResults.query)}</span>
                      </div>
                    ))}
                  </div>
                );
              })
            )}
          </div>
        )}

        {!searchResults && items.length === 0 && !dragging && (
          <div className="flex flex-col items-center justify-center py-12" style={{ color: "var(--text-secondary)" }}>
            <FolderOpen className="w-16 h-16 mb-4 opacity-50" />
            <p>This folder is empty</p>
            <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "0.5rem" }}>Drag & drop files to upload</p>
          </div>
        )}

        {dragging && (
          <div className="flex flex-col items-center justify-center py-12" style={{ color: "var(--accent)" }}>
            <Upload className="w-16 h-16 mb-4" />
            <p>Drop files to upload</p>
          </div>
        )}

        {/* List View */}
        {!searchResults && viewMode === "list" && items.length > 0 && !dragging && (
          <div className="rounded-xl overflow-hidden" style={{ backgroundColor: "var(--card)" }}>
            <div
              className="hidden md:grid grid-cols-12 gap-4 px-4 md:px-6 py-2 md:py-3 text-xs md:text-sm font-medium"
              style={{ backgroundColor: "var(--background)", color: "var(--text-secondary)" }}
            >
              <div className="col-span-6">Name</div>
              <div className="col-span-2">Size</div>
              <div className="col-span-3">Modified</div>
              <div className="col-span-1"></div>
            </div>

            {items.map((item) => {
              const Icon = getFileIcon(item.name, item.type);
              const iconColor = getFileColor(item.name, item.type);
              const filePath = path ? `${path}/${item.name}` : item.name;

              return (
                <div
                  key={item.name}
                  className="flex md:grid md:grid-cols-12 gap-2 md:gap-4 px-3 md:px-6 py-2.5 md:py-3 cursor-pointer transition-colors hover:opacity-80 group"
                  style={{ borderBottom: "1px solid var(--border)", position: "relative" }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = "var(--background)"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = "transparent"; setActionMenu(null); }}
                >
                  {/* Name */}
                  <div
                    className="md:col-span-6 flex items-center gap-2 md:gap-3 min-w-0 flex-1"
                    onClick={() => handleItemClick(item)}
                  >
                    <Icon className="w-4 h-4 md:w-5 md:h-5 shrink-0" style={{ color: iconColor }} />
                    <span className="truncate text-sm md:text-base" style={{ color: "var(--text-primary)" }}>
                      {item.name}
                    </span>
                    {isEditable(item.name) && item.type === "file" && (
                      <span style={{ fontSize: "0.65rem", color: "var(--text-muted)", opacity: 0 }} className="group-hover:opacity-100">
                        edit
                      </span>
                    )}
                  </div>

                  {/* Size */}
                  <div className="md:col-span-2 text-xs md:text-sm flex items-center" style={{ color: "var(--text-secondary)" }}
                    onClick={() => handleItemClick(item)}
                  >
                    {item.type === "folder" ? "—" : formatFileSize(item.size)}
                  </div>

                  {/* Modified */}
                  <div
                    className="hidden md:col-span-3 md:text-sm md:flex items-center"
                    style={{ color: "var(--text-secondary)" }}
                    onClick={() => handleItemClick(item)}
                  >
                    {format(new Date(item.modified), "MMM d, yyyy HH:mm")}
                  </div>

                  {/* Actions */}
                  <div className="md:col-span-1 flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    {item.type === "file" && (
                      <button
                        onClick={(e) => { e.stopPropagation(); handleDownload(item); }}
                        title="Download"
                        style={{ padding: "0.25rem", borderRadius: "0.25rem", background: "none", border: "none", cursor: "pointer", color: "var(--text-muted)" }}
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {item.type === "folder" && (
                      <button
                        onClick={(e) => { e.stopPropagation(); openRename(item); }}
                        title="Rename folder"
                        style={{ padding: "0.25rem", borderRadius: "0.25rem", background: "none", border: "none", cursor: "pointer", color: "var(--text-muted)" }}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      onClick={(e) => { e.stopPropagation(); setConfirmDelete(item); }}
                      title="Delete"
                      style={{ padding: "0.25rem", borderRadius: "0.25rem", background: "none", border: "none", cursor: "pointer", color: "var(--text-muted)" }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Grid View */}
        {!searchResults && viewMode === "grid" && items.length > 0 && !dragging && (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 md:gap-4 p-4">
            {items.map((item) => {
              const Icon = getFileIcon(item.name, item.type);
              const iconColor = getFileColor(item.name, item.type);

              return (
                <div
                  key={item.name}
                  onClick={() => handleItemClick(item)}
                  className="flex flex-col items-center p-3 md:p-4 rounded-xl cursor-pointer transition-all group relative"
                  style={{ backgroundColor: "var(--card)" }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = "var(--background)"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = "var(--card)"; }}
                >
                  <Icon className="w-10 h-10 md:w-12 md:h-12 mb-2 md:mb-3 group-hover:scale-110 transition-transform" style={{ color: iconColor }} />
                  <span className="text-xs md:text-sm text-center truncate w-full" style={{ color: "var(--text-primary)" }} title={item.name}>
                    {item.name}
                  </span>
                  <span className="text-[10px] md:text-xs mt-0.5 md:mt-1" style={{ color: "var(--text-muted)" }}>
                    {item.type === "folder" ? "Folder" : formatFileSize(item.size)}
                  </span>

                  {/* Quick action buttons on hover */}
                  <div style={{
                    position: "absolute", top: "0.25rem", right: "0.25rem",
                    display: "flex", gap: "0.125rem",
                    opacity: 0,
                  }} className="group-hover:!opacity-100">
                    {item.type === "file" && (
                      <button
                        onClick={(e) => { e.stopPropagation(); handleDownload(item); }}
                        style={{ padding: "0.2rem", borderRadius: "0.25rem", background: "var(--card-elevated)", border: "none", cursor: "pointer", color: "var(--text-muted)" }}
                      >
                        <Download className="w-3 h-3" />
                      </button>
                    )}
                    {item.type === "folder" && (
                      <button
                        onClick={(e) => { e.stopPropagation(); openRename(item); }}
                        title="Rename folder"
                        style={{ padding: "0.2rem", borderRadius: "0.25rem", background: "var(--card-elevated)", border: "none", cursor: "pointer", color: "var(--text-muted)" }}
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      onClick={(e) => { e.stopPropagation(); setConfirmDelete(item); }}
                      style={{ padding: "0.2rem", borderRadius: "0.25rem", background: "var(--card-elevated)", border: "none", cursor: "pointer", color: "var(--text-muted)" }}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <div style={{
          position: "fixed", inset: 0, zIndex: 999,
          backgroundColor: "rgba(0,0,0,0.7)",
          display: "flex", alignItems: "center", justifyContent: "center",
        }}>
          <div style={{
            backgroundColor: "var(--card)", borderRadius: "1rem",
            padding: "2rem", maxWidth: "400px", width: "90%",
            border: "1px solid var(--border)",
          }}>
            <h3 style={{ color: "var(--text-primary)", marginBottom: "0.75rem", fontSize: "1.1rem", fontWeight: 600 }}>
              Delete {confirmDelete.type === "folder" ? "Folder" : "File"}?
            </h3>
            <p style={{ color: "var(--text-secondary)", marginBottom: "1.5rem", fontSize: "0.9rem" }}>
              Are you sure you want to delete <strong style={{ color: "var(--text-primary)" }}>{confirmDelete.name}</strong>?
              {confirmDelete.type === "folder" && " This will delete all contents inside."}
              This action cannot be undone.
            </p>
            <div style={{ display: "flex", gap: "0.75rem", justifyContent: "flex-end" }}>
              <button
                onClick={() => setConfirmDelete(null)}
                style={{ padding: "0.5rem 1rem", borderRadius: "0.5rem", background: "var(--card-elevated)", color: "var(--text-secondary)", border: "none", cursor: "pointer" }}
              >
                Cancel
              </button>
              <button
                onClick={() => handleDelete(confirmDelete)}
                style={{ padding: "0.5rem 1rem", borderRadius: "0.5rem", background: "var(--error, #ef4444)", color: "#fff", border: "none", cursor: "pointer", fontWeight: 600 }}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rename Folder Modal */}
      {renameTarget && (
        <div
          onClick={closeRename}
          style={{
            position: "fixed", inset: 0, zIndex: 999,
            backgroundColor: "rgba(0,0,0,0.7)",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: "var(--card)", borderRadius: "1rem",
              padding: "2rem", maxWidth: "440px", width: "90%",
              border: "1px solid var(--border)",
            }}
          >
            <h3 style={{ color: "var(--text-primary)", marginBottom: "0.75rem", fontSize: "1.1rem", fontWeight: 600 }}>
              폴더 이름 변경
            </h3>
            <input
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) handleRename();
                if (e.key === "Escape") closeRename();
              }}
              disabled={renaming}
              style={{
                width: "100%", padding: "0.5rem 0.75rem", borderRadius: "0.5rem",
                border: "1px solid var(--border)", background: "var(--background)",
                color: "var(--text-primary)", fontSize: "0.9rem", outline: "none",
              }}
            />
            <p style={{ color: "var(--text-muted)", marginTop: "0.5rem", fontSize: "0.75rem" }}>
              이 폴더 경로를 참조하는 스크립트·cron·심링크는 자동으로 바뀌지 않습니다.
            </p>
            {renameError && (
              <p style={{ color: "var(--error, #ef4444)", marginTop: "0.5rem", fontSize: "0.8rem" }}>{renameError}</p>
            )}
            <div style={{ display: "flex", gap: "0.75rem", justifyContent: "flex-end", marginTop: "1.25rem" }}>
              <button
                onClick={closeRename}
                disabled={renaming}
                style={{ padding: "0.5rem 1rem", borderRadius: "0.5rem", background: "var(--card-elevated)", color: "var(--text-secondary)", border: "none", cursor: "pointer" }}
              >
                Cancel
              </button>
              <button
                onClick={handleRename}
                disabled={renaming || !renameValue.trim()}
                style={{ padding: "0.5rem 1rem", borderRadius: "0.5rem", background: "var(--accent)", color: "#000", border: "none", cursor: renaming ? "not-allowed" : "pointer", fontWeight: 600, opacity: renaming ? 0.7 : 1 }}
              >
                {renaming ? "Renaming..." : "Rename"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* File Preview Modal */}
      {previewFile && (
        <FilePreview
          workspace={previewFile.workspace}
          path={previewFile.path}
          name={previewFile.name}
          fullPath={joinFullPath(rootPath, previewFile.path)}
          onClose={() => setPreviewFile(null)}
        />
      )}

      {/* Monaco Editor Modal */}
      {editorFile && (
        <EditorModal
          workspace={editorFile.workspace}
          filePath={editorFile.path}
          fileName={editorFile.name}
          fullPath={joinFullPath(rootPath, editorFile.path)}
          onClose={() => { setEditorFile(null); loadItems(); }}
        />
      )}
    </>
  );
}
