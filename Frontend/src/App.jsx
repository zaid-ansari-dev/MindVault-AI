import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

// MindVault UI — authentication, live library, uploads and grounded AI chat are connected.
// Document full-text reading and backend deletion remain future integrations.

const INITIAL_CHAT = [
  {
    id: "welcome",
    role: "assistant",
    time: "Just now",
    text: "Hi there. I can help you make sense of the material you have added to MindVault. Ask a question, compare ideas across documents, or dig deeper into a topic.",
    sources: [],
  },
];

function formatApiDate(value) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";

  const now = new Date();
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dateStart = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  );
  const daysAgo = Math.round(
    (dayStart.getTime() - dateStart.getTime()) / 86400000,
  );

  if (daysAgo === 0) return "Today";
  if (daysAgo === 1) return "Yesterday";
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}

function mapApiFileToDocument(file, index) {
  const fileName =
    typeof file.fileName === "string" ? file.fileName : "Untitled document";
  const fileType =
    String(file.fileType || "pdf").toLowerCase() === "txt" ? "TXT" : "PDF";
  const status = ["PENDING", "PROCESSING", "READY", "FAILED"].includes(
    file.status,
  )
    ? file.status
    : "PENDING";
  const tags = Array.isArray(file.topicTags)
    ? file.topicTags
        .filter((tag) => typeof tag === "string" && tag.trim())
        .map((tag) => tag.trim())
    : typeof file.topicTags === "string"
      ? file.topicTags
          .split(/[,;\n]/)
          .map((tag) => tag.trim())
          .filter(Boolean)
      : [];
  const title = fileName
    .replace(/\.(pdf|txt)$/i, "")
    .replace(/[_]+/g, " ")
    .trim();
  const summary =
    file.aiSummary ||
    (status === "FAILED"
      ? file.processingError ||
        "Processing failed. Review this document and try again."
      : status === "PENDING" || status === "PROCESSING"
        ? "Your document is being prepared for the learning library."
        : "No AI summary is available for this document yet.");
  const accents = ["lavender", "sage", "peach", "blue", "rose", "sand"];

  return {
    id: file.id,
    title: title || fileName,
    type: fileType,
    // The current GET /api/files response does not include the original byte size.
    size: "Not provided",
    date: formatApiDate(file.uploadedAt),
    status,
    tags,
    summary,
    pages: null,
    accent: accents[index % accents.length],
    image: "",
    category:
      tags[0] || (fileType === "PDF" ? "PDF document" : "Text document"),
    // The current timeline endpoint deliberately returns metadata, not extractedText.
    content: "",
    processedAt: file.processedAt ? formatApiDate(file.processedAt) : null,
  };
}

const navItems = [
  { id: "dashboard", label: "Overview", icon: "grid" },
  { id: "library", label: "My library", icon: "library" },
  { id: "assistant", label: "Study assistant", icon: "sparkles" },
];

function Icon({ name, size = 18, strokeWidth = 1.8, className = "" }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    className,
    "aria-hidden": true,
  };
  const paths = {
    grid: (
      <>
        <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
        <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
        <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
        <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
      </>
    ),
    library: (
      <>
        <path d="M5 4.5A2.5 2.5 0 0 1 7.5 2H20v17H7.5A2.5 2.5 0 0 0 5 21.5z" />
        <path d="M5 4.5v17M8.5 6H16M8.5 10H16" />
      </>
    ),
    sparkles: (
      <>
        <path d="m12 3 1.35 5.65L19 10l-5.65 1.35L12 17l-1.35-5.65L5 10l5.65-1.35z" />
        <path d="m19 15 .7 2.3L22 18l-2.3.7L19 21l-.7-2.3L16 18l2.3-.7z" />
        <path d="m5 2 .6 2.4L8 5l-2.4.6L5 8l-.6-2.4L2 5l2.4-.6z" />
      </>
    ),
    search: (
      <>
        <circle cx="10.8" cy="10.8" r="6.8" />
        <path d="m16 16 4.5 4.5" />
      </>
    ),
    plus: (
      <>
        <path d="M12 5v14M5 12h14" />
      </>
    ),
    arrow: (
      <>
        <path d="M5 12h14M13 6l6 6-6 6" />
      </>
    ),
    chevron: <path d="m7 10 5 5 5-5" />,
    back: (
      <>
        <path d="m14.5 5-7 7 7 7" />
        <path d="M8 12h12" />
      </>
    ),
    upload: (
      <>
        <path d="M12 16V4m-4 4 4-4 4 4" />
        <path d="M4 15v4a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-4" />
      </>
    ),
    file: (
      <>
        <path d="M6 2.8h8l4.5 4.5v13.9H6z" />
        <path d="M14 2.8v5h4.5M9 13h6M9 16.5h6" />
      </>
    ),
    pdf: (
      <>
        <path d="M6 2.8h8l4.5 4.5v13.9H6z" />
        <path d="M14 2.8v5h4.5" />
        <path d="M8.5 15.5h7M8.5 12.5h7" />
      </>
    ),
    message: (
      <>
        <path d="M20.5 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.95L3 20l.95-4.4A8.5 8.5 0 1 1 20.5 11.5Z" />
        <path d="M8 11.5h8M8 8.5h5" />
      </>
    ),
    clock: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3.5 2" />
      </>
    ),
    check: <path d="m5 12 4.5 4.5L19 7" />,
    checkCircle: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="m8 12 2.5 2.5L16 9" />
      </>
    ),
    dots: (
      <>
        <circle cx="5" cy="12" r=".8" />
        <circle cx="12" cy="12" r=".8" />
        <circle cx="19" cy="12" r=".8" />
      </>
    ),
    settings: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path
          d="m19.4 15 .1.1 1.1 1.9-1.6 2.8-2.2-.4-.2.1-1.3 1.6h-3.2l-1.3-1.6-.2-.1-2.2.4-1.6-2.8 1.1-1.9.1-.2-.3-2.2-1.8-1.3V8.2l1.8-1.3.3-2.2-.1-.2-1.1-1.9 1.6-2.8 2.2.4.2-.1L11.9.5h3.2l1.3 1.6.2.1 2.2-.4 1.6 2.8-1.1 1.9-.1.2.3 2.2 1.8 1.3v3.2l-1.8 1.3z"
          transform="translate(0 2) scale(.82) translate(2.2 0)"
        />
      </>
    ),
    user: (
      <>
        <circle cx="12" cy="8" r="3.5" />
        <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
      </>
    ),
    logout: (
      <>
        <path d="M10 17l5-5-5-5M15 12H3" />
        <path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6" />
      </>
    ),
    trash: (
      <>
        <path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 14h11l1-14M9 7V4h6v3" />
      </>
    ),
    refresh: (
      <>
        <path d="M20 7v5h-5M4 17v-5h5" />
        <path d="M5.5 9A7 7 0 0 1 18 6l2 6M4 12l2 6a7 7 0 0 0 12.5-3" />
      </>
    ),
    filter: (
      <>
        <path d="M4 5h16M7 12h10M10 19h4" />
      </>
    ),
    book: (
      <>
        <path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v18H6.5A2.5 2.5 0 0 0 4 22.5z" />
        <path d="M4 4.5v18M8 6h8" />
      </>
    ),
    bookmark: (
      <path d="M6 3.5A1.5 1.5 0 0 1 7.5 2h9A1.5 1.5 0 0 1 18 3.5V22l-6-4-6 4z" />
    ),
    moon: <path d="M20.5 15.5A8.5 8.5 0 0 1 8.5 3.5a8.8 8.8 0 1 0 12 12z" />,
    sun: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" />
      </>
    ),
    close: (
      <>
        <path d="m6 6 12 12M18 6 6 18" />
      </>
    ),
    info: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5M12 8h.01" />
      </>
    ),
    external: (
      <>
        <path d="M14 4h6v6M20 4l-9 9" />
        <path d="M18 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6" />
      </>
    ),
    layers: (
      <>
        <path d="m12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5" />
      </>
    ),
    menu: (
      <>
        <path d="M4 6h16M4 12h16M4 18h16" />
      </>
    ),
    send: (
      <>
        <path d="m21 3-7.2 18-3.8-7-7-3.8z" />
        <path d="M21 3 10 14" />
      </>
    ),
    sparkleSmall: (
      <path d="m12 2 1.6 7.4L21 11l-7.4 1.6L12 20l-1.6-7.4L3 11l7.4-1.6z" />
    ),
    sunburst: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M12 2v3m0 14v3M2 12h3m14 0h3M4.9 4.9l2.2 2.2m9.8 9.8 2.2 2.2m0-14.2-2.2 2.2m-9.8 9.8-2.2 2.2" />
      </>
    ),
    cloud: (
      <>
        <path d="M7 18h10a4 4 0 0 0 .4-8A6 6 0 0 0 6 8.5 4.8 4.8 0 0 0 7 18Z" />
      </>
    ),
  };
  return <svg {...common}>{paths[name] || paths.file}</svg>;
}

function LogoMark({ small = false }) {
  return (
    <span
      className={`logo-mark ${small ? "logo-mark-small" : ""}`}
      aria-hidden="true"
    >
      <span />
      <span />
      <span />
      <span />
    </span>
  );
}

function StatusPill({ status }) {
  const map = {
    READY: ["Ready", "ready"],
    PROCESSING: ["Processing", "processing"],
    PENDING: ["Queued", "pending"],
    FAILED: ["Needs attention", "failed"],
  };
  const [label, cls] = map[status] || map.READY;
  return (
    <span className={`status-pill ${cls}`}>
      <i />
      {label}
    </span>
  );
}

function DocumentCover({ doc, compact = false, onClick }) {
  return (
    <button
      className={`document-cover cover-${doc.accent || "lavender"} ${compact ? "cover-compact" : ""}`}
      onClick={onClick}
      type="button"
      aria-label={`Open ${doc.title}`}
    >
      {doc.image && <img src={doc.image} alt="" loading="lazy" />}
      <span className="cover-shade" />
      <span className="cover-kicker">{doc.category || "Study material"}</span>
      <span className="cover-title">{doc.title}</span>
      <span className="cover-foot">
        <span>{doc.type || "PDF"}</span>
        <span>{doc.pages ? `${doc.pages} pages` : "New upload"}</span>
      </span>
      <span className="cover-stamp">
        <LogoMark small />
      </span>
    </button>
  );
}

function Modal({ children, onClose, wide = false }) {
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <section
        className={`modal ${wide ? "modal-wide" : ""}`}
        role="dialog"
        aria-modal="true"
      >
        <button
          className="icon-button modal-close"
          type="button"
          onClick={onClose}
          aria-label="Close"
        >
          <Icon name="close" />
        </button>
        {children}
      </section>
    </div>
  );
}

function App() {
  const [page, setPage] = useState("dashboard");
  const [documents, setDocuments] = useState([]);
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const [documentsError, setDocumentsError] = useState("");
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState("");
  const [activeDocId, setActiveDocId] = useState("");
  const [query, setQuery] = useState("");
  const [libraryFilter, setLibraryFilter] = useState("All");
  const [sortOrder, setSortOrder] = useState("recent");
  const [showSort, setShowSort] = useState(false);
  const [viewMode, setViewMode] = useState("grid");
  const [modal, setModal] = useState(null);
  const [profileMenu, setProfileMenu] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [toast, setToast] = useState("");
  const [chatMessages, setChatMessages] = useState(INITIAL_CHAT);
  const [chatInput, setChatInput] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [selectedSource, setSelectedSource] = useState(null);
  const [settings, setSettings] = useState({
    compact: false,
    tips: true,
    email: false,
  });
  const [authMode, setAuthMode] = useState("login");
  const [signedIn, setSignedIn] = useState(false);
  const [authChecking, setAuthChecking] = useState(true);
  const [authBusy, setAuthBusy] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [authForm, setAuthForm] = useState({
    name: "",
    email: "",
    password: "",
  });
  const [authError, setAuthError] = useState("");
  const fileInputRef = useRef(null);
  const chatEndRef = useRef(null);

  useEffect(() => {
    let stillMounted = true;

    const checkExistingSession = async () => {
      try {
        const response = await fetch("/api/auth/me", {
          method: "GET",
          credentials: "include",
        });

        if (!response.ok) {
          throw new Error("No active session");
        }

        const user = await response.json();
        if (stillMounted) {
          setCurrentUser(user);
          setSignedIn(true);
        }
      } catch {
        if (stillMounted) {
          setCurrentUser(null);
          setSignedIn(false);
        }
      } finally {
        if (stillMounted) setAuthChecking(false);
      }
    };

    checkExistingSession();
    return () => {
      stillMounted = false;
    };
  }, []);

  const userDisplayName =
    currentUser?.name || currentUser?.email || "MindVault member";
  const userInitials =
    userDisplayName
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join("") || "MV";

  const loadDocuments = useCallback(async (signal) => {
    setDocumentsLoading(true);
    setDocumentsError("");

    try {
      const response = await fetch("/api/files/", {
        method: "GET",
        credentials: "include",
        signal,
      });
      const result = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          result?.message ||
            `Could not load your library (HTTP ${response.status}).`,
        );
      }
      if (!Array.isArray(result)) {
        throw new Error("The server returned an unexpected library response.");
      }

      const mappedDocuments = result.map(mapApiFileToDocument);
      setDocuments(mappedDocuments);
      setActiveDocId((currentId) =>
        mappedDocuments.some((doc) => doc.id === currentId)
          ? currentId
          : mappedDocuments[0]?.id || "",
      );
      return true;
    } catch (error) {
      if (error.name !== "AbortError") {
        setDocumentsError(
          error.message || "Could not load your library. Please try again.",
        );
      }
      return false;
    } finally {
      if (!signal?.aborted) setDocumentsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!signedIn) {
      setDocuments([]);
      setActiveDocId("");
      setDocumentsError("");
      setDocumentsLoading(false);
      return undefined;
    }

    const controller = new AbortController();
    loadDocuments(controller.signal);
    return () => controller.abort();
  }, [signedIn, loadDocuments]);

  const signOut = async () => {
    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          result.message || "Could not sign out. Please try again.",
        );
      }
      setCurrentUser(null);
      setSignedIn(false);
      setAuthMode("login");
      setAuthForm({ name: "", email: "", password: "" });
      setToast("You have signed out.");
    } catch (error) {
      setToast(error.message || "Sign out failed. Please try again.");
    }
  };

  const activeDoc =
    documents.find((doc) => doc.id === activeDocId) || documents[0];
  const readyCount = documents.filter((doc) => doc.status === "READY").length;
  const processingCount = documents.filter((doc) =>
    ["PENDING", "PROCESSING"].includes(doc.status),
  ).length;
  useEffect(() => {
    if (toast) {
      const timer = window.setTimeout(() => setToast(""), 3200);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [toast]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [chatMessages, chatBusy]);

  useEffect(() => {
    const onKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        document.getElementById("global-search")?.focus();
      }
      if (event.key === "Escape") {
        setModal(null);
        setProfileMenu(false);
        setMobileNav(false);
        setSelectedSource(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const filteredDocuments = useMemo(() => {
    let result = [...documents];
    const term = query.trim().toLowerCase();
    if (term && page === "library") {
      result = result.filter((doc) =>
        [doc.title, doc.category, ...(doc.tags || [])]
          .join(" ")
          .toLowerCase()
          .includes(term),
      );
    }
    if (libraryFilter !== "All") {
      result = result.filter((doc) =>
        libraryFilter === "Ready"
          ? doc.status === "READY"
          : libraryFilter === "Processing"
            ? ["PENDING", "PROCESSING"].includes(doc.status)
            : doc.status === "FAILED",
      );
    }
    result.sort((a, b) =>
      sortOrder === "az"
        ? a.title.localeCompare(b.title)
        : documents.indexOf(a) - documents.indexOf(b),
    );
    return result;
  }, [documents, query, libraryFilter, sortOrder, page]);

  const navigate = (nextPage) => {
    setPage(nextPage);
    setMobileNav(false);
    setProfileMenu(false);
    setQuery("");
    if (nextPage !== "library") setLibraryFilter("All");
  };

  const openDocument = (doc) => {
    setActiveDocId(doc.id);
    setPage("document");
    setMobileNav(false);
  };

  const startChatAbout = (doc) => {
    setPage("assistant");
    if (doc) {
      setChatInput(
        `Help me understand the key ideas in “${doc.title}” using my uploaded material.`,
      );
    }
  };

  const handleFiles = async (fileList) => {
    const chosen = Array.from(fileList || []);
    if (!chosen.length || uploadBusy) return;

    const maxBytes = 10 * 1024 * 1024;
    const accepted = [];
    const rejected = [];

    for (const file of chosen) {
      const ext = file.name.split(".").pop()?.toLowerCase();
      if (!["pdf", "txt"].includes(ext)) {
        rejected.push(`${file.name}: only PDF and TXT files are supported`);
      } else if (file.size > maxBytes) {
        rejected.push(`${file.name}: exceeds the 10 MB limit`);
      } else {
        accepted.push(file);
      }
    }

    if (!accepted.length) {
      setToast(
        rejected.length ? rejected.join(" · ") : "Choose a PDF or TXT file.",
      );
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    setUploadBusy(true);
    setUploadProgress(
      `Preparing ${accepted.length} file${accepted.length === 1 ? "" : "s"}…`,
    );
    const uploaded = [];
    const failures = [...rejected];

    try {
      for (let index = 0; index < accepted.length; index += 1) {
        const file = accepted[index];
        setUploadProgress(
          `Uploading ${index + 1} of ${accepted.length}: ${file.name}`,
        );

        const formData = new FormData();
        formData.append("file", file);

        let response;
        let result;
        try {
          response = await fetch("/api/files/", {
            method: "POST",
            credentials: "include",
            body: formData,
          });
          result = await response.json().catch(() => ({}));
        } catch (networkError) {
          throw new Error(
            `Could not reach MindVault while uploading ${file.name}. ${networkError.message || "Check that the backend is running."}`,
          );
        }

        if (!response.ok) {
          failures.push(
            `${file.name}: ${result.message || `Upload failed (HTTP ${response.status})`}`,
          );
          continue;
        }

        if (!result.file?.id) {
          failures.push(
            `${file.name}: the server did not return the uploaded file record`,
          );
          continue;
        }

        uploaded.push(result.file);
      }

      if (uploaded.length > 0) {
        setPage("library");
        setQuery("");
        setLibraryFilter("All");
        await loadDocuments();
      }

      if (uploaded.length > 0 && failures.length === 0) {
        const ready = uploaded.filter((file) => file.status === "READY").length;
        const failed = uploaded.filter(
          (file) => file.status === "FAILED",
        ).length;
        const processing = uploaded.length - ready - failed;
        const statusText =
          failed > 0
            ? `${failed} need attention`
            : processing > 0
              ? `${processing} still processing`
              : `${ready} ready to explore`;
        setToast(
          `${uploaded.length} file${uploaded.length === 1 ? "" : "s"} uploaded · ${statusText}.`,
        );
        setModal(null);
      } else if (uploaded.length > 0) {
        setToast(
          `${uploaded.length} uploaded; ${failures.length} could not be uploaded. ${failures.slice(0, 2).join(" · ")}`,
        );
        setModal(null);
      } else {
        setToast(failures.slice(0, 3).join(" · ") || "No files were uploaded.");
      }
    } catch (error) {
      setToast(
        error.message || "The upload could not be completed. Please try again.",
      );
    } finally {
      setUploadBusy(false);
      setUploadProgress("");
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const deleteDocument = (id) => {
    const target = documents.find((doc) => doc.id === id);
    setDocuments((current) => current.filter((doc) => doc.id !== id));
    if (activeDocId === id) setPage("library");
    setModal(null);
    setToast(`“${target?.title || "Document"}” removed from this prototype.`);
  };

  const retryDocument = (id) => {
    setDocuments((current) =>
      current.map((doc) =>
        doc.id === id ? { ...doc, status: "PROCESSING" } : doc,
      ),
    );
    setModal(null);
    setToast("Processing has been restarted in the prototype.");
  };

  const sendChat = async (text = chatInput) => {
    const clean = text.trim();
    if (!clean || chatBusy) return;
    if (clean.length > 2000) {
      setToast("Please keep your question under 2,000 characters.");
      return;
    }

    const userMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      text: clean,
      time: "Just now",
      sources: [],
    };

    setChatMessages((current) => [...current, userMessage]);
    setChatInput("");
    setChatBusy(true);

    // Safety net: never leave the assistant spinner running indefinitely.
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 200000);

    try {
      const response = await fetch("/api/chat/query", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: clean }),
        signal: controller.signal,
      });
      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          result?.message ||
            `The Study Assistant request failed (HTTP ${response.status}).`,
        );
      }
      if (
        typeof result?.answer !== "string" ||
        !Array.isArray(result.sources)
      ) {
        throw new Error(
          "The server returned an unexpected Study Assistant response.",
        );
      }

      const validSources = result.sources
        .filter(
          (source) =>
            source &&
            typeof source.fileId === "string" &&
            typeof source.fileName === "string",
        )
        .map((source) => ({
          sourceId: String(source.sourceId || "S?"),
          fileId: source.fileId,
          fileName: source.fileName,
          chunkIndex: Number.isFinite(Number(source.chunkIndex))
            ? Number(source.chunkIndex)
            : "—",
          similarity: Number.isFinite(Number(source.similarity))
            ? Number(source.similarity)
            : 0,
        }));

      setChatMessages((current) => [
        ...current,
        {
          id: `assistant-${Date.now()}`,
          role: "assistant",
          text: result.answer,
          time: "Just now",
          sources: validSources,
        },
      ]);
    } catch (error) {
      setChatMessages((current) => [
        ...current,
        {
          id: `assistant-error-${Date.now()}`,
          role: "assistant",
          text:
            error?.name === "AbortError"
              ? "The Study Assistant took longer than 200 seconds. The AI service may be overloaded. Please try again shortly."
              : error.message ||
                "I couldn't reach the Study Assistant. Please try again.",
          time: "Just now",
          sources: [],
          error: true,
        },
      ]);
    } finally {
      window.clearTimeout(timeoutId);
      setChatBusy(false);
    }
  };

  const openSource = (source) => setSelectedSource(source);

  const submitAuth = async (event) => {
    event.preventDefault();
    setAuthError("");

    if (!authForm.email.trim() || !authForm.password) {
      setAuthError("Enter an email address and password to continue.");
      return;
    }
    if (authMode === "register" && !authForm.name.trim()) {
      setAuthError("Please add your name.");
      return;
    }

    const isRegister = authMode === "register";
    const endpoint = isRegister ? "/api/auth/register" : "/api/auth/login";
    const requestBody = isRegister
      ? {
          name: authForm.name.trim(),
          email: authForm.email.trim(),
          password: authForm.password,
        }
      : {
          email: authForm.email.trim(),
          password: authForm.password,
        };

    try {
      setAuthBusy(true);
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(requestBody),
      });
      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          result.message || "Authentication failed. Please try again.",
        );
      }
      if (!result.user) {
        throw new Error(
          "The server did not return the account details. Please try again.",
        );
      }

      setCurrentUser(result.user);
      setSignedIn(true);
      setPage("dashboard");
      setAuthForm((current) => ({ ...current, password: "" }));
      setToast(
        isRegister ? "Your MindVault account is ready." : "Welcome back.",
      );
    } catch (error) {
      setAuthError(
        error.message ||
          "Could not connect to MindVault. Check that the backend is running.",
      );
    } finally {
      setAuthBusy(false);
    }
  };

  const pageTitle =
    page === "dashboard"
      ? "Your learning space"
      : page === "library"
        ? "My library"
        : page === "assistant"
          ? "Study assistant"
          : page === "document"
            ? "Document"
            : "Settings";

  if (authChecking) {
    return (
      <div className="auth-screen">
        <style>{styles}</style>
        <div
          className="auth-panel"
          style={{
            gridColumn: "1 / -1",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <div className="auth-form" style={{ textAlign: "center" }}>
            <LogoMark />
            <h1>Opening your space.</h1>
            <p className="muted">Checking your MindVault session…</p>
          </div>
        </div>
      </div>
    );
  }

  if (!signedIn) {
    return (
      <div className="auth-screen">
        <style>{styles}</style>
        <div className="auth-art">
          <div className="auth-art-orbit orbit-one" />
          <div className="auth-art-orbit orbit-two" />
          <div className="auth-art-copy">
            <LogoMark />
            <span className="brand-name">mindvault</span>
            <p>A quieter place to collect what you learn.</p>
          </div>
          <div className="auth-paper-stack">
            <div className="auth-paper paper-a">
              <span>01 / NOTES</span>
              <b>
                Ideas worth
                <br />
                returning to.
              </b>
              <i>MindVault Study Archive</i>
            </div>
            <div className="auth-paper paper-b">
              <span>02 / RESEARCH</span>
              <b>
                Make connections.
                <br />
                Find clarity.
              </b>
            </div>
            <div className="auth-paper paper-c">
              <span>03 / LEARNING</span>
              <b>
                Keep your
                <br />
                curiosity close.
              </b>
            </div>
          </div>
          <div className="auth-art-footer">
            A personal knowledge studio <span>EST. 2026</span>
          </div>
        </div>
        <div className="auth-panel">
          <div className="auth-panel-top">
            <span>Already have a space?</span>
            <button
              className="text-button"
              onClick={() =>
                setAuthMode(authMode === "login" ? "register" : "login")
              }
            >
              {authMode === "login" ? "Create an account" : "Sign in"}
            </button>
          </div>
          <form className="auth-form" onSubmit={submitAuth}>
            <span className="eyebrow">YOUR PERSONAL LEARNING SPACE</span>
            <h1>
              {authMode === "login"
                ? "Welcome back."
                : "Begin with a blank page."}
            </h1>
            <p className="muted">
              {authMode === "login"
                ? "Pick up where your curiosity left off."
                : "Create a home for the things you want to understand."}
            </p>
            {authMode === "register" && (
              <label className="field-label">
                Full name
                <input
                  value={authForm.name}
                  onChange={(e) =>
                    setAuthForm({ ...authForm, name: e.target.value })
                  }
                  placeholder="Your name"
                />
              </label>
            )}
            <label className="field-label">
              Email address
              <input
                type="email"
                value={authForm.email}
                onChange={(e) =>
                  setAuthForm({ ...authForm, email: e.target.value })
                }
                placeholder="you@example.com"
              />
            </label>
            <label className="field-label">
              Password
              <input
                type="password"
                value={authForm.password}
                onChange={(e) =>
                  setAuthForm({ ...authForm, password: e.target.value })
                }
                placeholder="Enter your password"
              />
            </label>
            {authError && <p className="form-error">{authError}</p>}
            <button
              className="primary-button auth-submit"
              type="submit"
              disabled={authBusy}
            >
              {authBusy
                ? "Please wait…"
                : authMode === "login"
                  ? "Enter MindVault"
                  : "Create my space"}{" "}
              {!authBusy && <Icon name="arrow" size={16} />}
            </button>
            <p className="auth-note">
              Sign in to access your personal learning space.
            </p>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className={`mv-shell ${settings.compact ? "compact-mode" : ""}`}>
      <style>{styles}</style>
      <aside className={`sidebar ${mobileNav ? "sidebar-open" : ""}`}>
        <div className="sidebar-brand">
          <LogoMark />
          <span className="brand-name">mindvault</span>
          <span className="brand-beta">PREVIEW</span>
        </div>
        <button
          className="new-content-button"
          onClick={() => setModal("upload")}
        >
          <Icon name="plus" size={17} />
          <span>New content</span>
          <kbd>⌘ N</kbd>
        </button>
        <div className="side-section-label">WORKSPACE</div>
        <nav className="main-nav" aria-label="Main navigation">
          {navItems.map((item) => (
            <button
              key={item.id}
              className={`nav-item ${page === item.id || (item.id === "library" && page === "document") ? "active" : ""}`}
              onClick={() => navigate(item.id)}
            >
              <Icon name={item.icon} size={18} />
              <span>{item.label}</span>
              {item.id === "library" && (
                <span className="nav-count">{documents.length}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-divider" />
        <div className="side-section-label side-label-row">
          <span>RECENTLY OPENED</span>
          <button
            className="tiny-icon-button"
            onClick={() => navigate("library")}
            aria-label="See all documents"
          >
            <Icon name="arrow" size={13} />
          </button>
        </div>
        <div className="recent-nav">
          {documents.slice(0, 4).map((doc) => (
            <button
              key={doc.id}
              className="recent-item"
              onClick={() => openDocument(doc)}
            >
              <span className={`recent-file file-${doc.accent || "lavender"}`}>
                <Icon name={doc.type === "TXT" ? "file" : "pdf"} size={13} />
              </span>
              <span className="recent-title">{doc.title}</span>
            </button>
          ))}
        </div>
        <div className="sidebar-bottom">
          <div className="storage-note">
            <span className="storage-icon">
              <Icon name="layers" size={15} />
            </span>
            <div>
              <b>Your library</b>
              <span>{documents.length} documents · file sizes unavailable</span>
            </div>
          </div>
          <button
            className={`nav-item ${page === "settings" ? "active" : ""}`}
            onClick={() => navigate("settings")}
          >
            <Icon name="settings" size={18} />
            <span>Settings</span>
          </button>
          <button
            className="profile-button"
            onClick={() => setProfileMenu(!profileMenu)}
          >
            <span className="avatar">{userInitials}</span>
            <span className="profile-meta">
              <b>{userDisplayName}</b>
              <small>Personal workspace</small>
            </span>
            <Icon name="dots" size={17} />
          </button>
          {profileMenu && (
            <div className="profile-popover">
              <button
                onClick={() => {
                  navigate("settings");
                  setProfileMenu(false);
                }}
              >
                <Icon name="user" size={15} /> Account settings
              </button>
              <button
                onClick={() => {
                  setProfileMenu(false);
                  signOut();
                }}
              >
                <Icon name="logout" size={15} /> Sign out
              </button>
            </div>
          )}
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="mobile-menu-button"
              onClick={() => setMobileNav(!mobileNav)}
              aria-label="Open navigation"
            >
              <Icon name="menu" />
            </button>
            <div className="breadcrumbs">
              <span>Workspace</span>
              <Icon name="arrow" size={12} />
              <b>{pageTitle}</b>
            </div>
          </div>
          <div className="topbar-actions">
            <label className="global-search">
              <Icon name="search" size={16} />
              <input
                id="global-search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  if (e.target.value) setPage("library");
                }}
                placeholder="Search your library"
              />
              <kbd>⌘ K</kbd>
            </label>
            <button
              className="topbar-upload"
              onClick={() => setModal("upload")}
            >
              <Icon name="plus" size={16} />
              <span>Add material</span>
            </button>
            <button
              className="top-avatar"
              onClick={() => navigate("settings")}
              aria-label="Open account settings"
            >
              {userInitials}
            </button>
          </div>
        </header>

        {page === "dashboard" && (
          <div className="page-content dashboard-page">
            <div className="greeting-row">
              <div>
                <span className="eyebrow">MONDAY, NOVEMBER 30, 2026</span>
                <h1>
                  Good afternoon, {currentUser?.name?.split(" ")[0] || "there"}
                  <span className="greeting-dot">.</span>
                </h1>
                <p className="page-subtitle">
                  A little progress adds up. Here's what's in your learning
                  space.
                </p>
              </div>
              <div className="greeting-mark">
                <span>✳</span>
                <small>
                  YOUR SPACE,
                  <br />
                  YOUR PACE
                </small>
              </div>
            </div>
            <section className="dashboard-hero">
              <div className="hero-copy">
                <span className="hero-label">
                  <Icon name="sparkleSmall" size={14} /> YOUR KNOWLEDGE, IN ONE
                  PLACE
                </span>
                <h2>
                  Keep the things
                  <br />
                  you learn <em>close.</em>
                </h2>
                <p>
                  Bring your study material together. Then ask better questions,
                  find connections and make the most of what you've collected.
                </p>
                <button
                  className="dark-button"
                  onClick={() => navigate("assistant")}
                >
                  Ask your study assistant <Icon name="arrow" size={16} />
                </button>
                <div className="hero-footnote">
                  <span className="pulse-dot" /> Your private learning archive
                </div>
              </div>
              <div className="hero-visual">
                <div className="hero-sun" />
                <div className="hero-image">
                  <img
                    src="https://images.unsplash.com/photo-1491841550275-ad7854e35ca6?auto=format&fit=crop&w=1100&q=88"
                    alt="Open books and study notes on a desk"
                  />
                </div>
                <div className="floating-note note-one">
                  <span className="note-icon note-lilac">
                    <Icon name="bookmark" size={14} />
                  </span>
                  <div>
                    <b>Save a thought</b>
                    <small>Return to it anytime</small>
                  </div>
                </div>
                <div className="floating-note note-two">
                  <span className="note-icon note-mint">
                    <Icon name="sparkles" size={14} />
                  </span>
                  <div>
                    <b>Find the connection</b>
                    <small>Ask across your material</small>
                  </div>
                </div>
                <div className="hero-number">
                  01 <span>— 05</span>
                </div>
              </div>
            </section>
            <div className="section-heading dashboard-section-heading">
              <div>
                <span className="eyebrow">YOUR MATERIAL</span>
                <h2>Pick up where you left off</h2>
              </div>
              <button
                className="subtle-link"
                onClick={() => navigate("library")}
              >
                View all documents <Icon name="arrow" size={15} />
              </button>
            </div>
            {documentsLoading ? (
              <div
                className="empty-state"
                role="status"
                style={{ minHeight: 120 }}
              >
                <p>Loading your documents…</p>
              </div>
            ) : documentsError ? (
              <div
                className="empty-state"
                role="alert"
                style={{ minHeight: 120 }}
              >
                <p>{documentsError}</p>
                <button
                  className="outline-button"
                  onClick={() => loadDocuments()}
                >
                  Retry
                </button>
              </div>
            ) : documents.length > 0 ? (
              <section className="recent-doc-grid">
                {documents.slice(0, 3).map((doc) => (
                  <article className="recent-doc-card" key={doc.id}>
                    <DocumentCover
                      doc={doc}
                      onClick={() => openDocument(doc)}
                    />
                    <div className="recent-doc-info">
                      <div className="recent-doc-top">
                        <span>{doc.category}</span>
                        <StatusPill status={doc.status} />
                      </div>
                      <button
                        className="document-title-button"
                        onClick={() => openDocument(doc)}
                      >
                        {doc.title}
                      </button>
                      <div className="doc-meta-line">
                        <span>{doc.type}</span>
                        <i /> <span>{doc.size}</span>
                        <i /> <span>{doc.date}</span>
                      </div>
                      <div className="doc-card-footer">
                        <span className="tag-dot">
                          {doc.tags?.[0] || "Study material"}
                        </span>
                        <button
                          className="round-arrow"
                          onClick={() => openDocument(doc)}
                          aria-label={`Open ${doc.title}`}
                        >
                          <Icon name="arrow" size={15} />
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </section>
            ) : (
              <div className="empty-state" style={{ minHeight: 120 }}>
                <p>
                  Your library is empty for now. Add a PDF or TXT document to
                  begin.
                </p>
                <button
                  className="outline-button"
                  onClick={() => setModal("upload")}
                >
                  <Icon name="plus" size={14} /> Add material
                </button>
              </div>
            )}
            <section className="bottom-dashboard-row">
              <div className="library-progress-panel">
                <div className="progress-panel-heading">
                  <div>
                    <span className="eyebrow">A QUICK LOOK</span>
                    <h3>Your library at a glance</h3>
                  </div>
                  <span className="panel-icon">
                    <Icon name="layers" size={18} />
                  </span>
                </div>
                <div className="library-stats">
                  <div>
                    <strong>
                      {documents.length.toString().padStart(2, "0")}
                    </strong>
                    <span>Documents saved</span>
                  </div>
                  <div>
                    <strong>{readyCount.toString().padStart(2, "0")}</strong>
                    <span>Ready to explore</span>
                  </div>
                  <div>
                    <strong>
                      {processingCount.toString().padStart(2, "0")}
                    </strong>
                    <span>Being prepared</span>
                  </div>
                </div>
                <div className="progress-track">
                  <span
                    style={{
                      width: `${documents.length ? (readyCount / documents.length) * 100 : 0}%`,
                    }}
                  />
                </div>
                <div className="progress-caption">
                  <span>Library processing</span>
                  <b>
                    {documents.length
                      ? Math.round((readyCount / documents.length) * 100)
                      : 0}
                    % ready
                  </b>
                </div>
              </div>
              <div className="assistant-promo">
                <div className="promo-orb">
                  <Icon name="sparkles" size={23} />
                </div>
                <div className="promo-copy">
                  <span className="eyebrow">A THOUGHTFUL STUDY PARTNER</span>
                  <h3>
                    Don't just collect.
                    <br />
                    <em>Understand.</em>
                  </h3>
                  <button
                    className="text-button"
                    onClick={() => navigate("assistant")}
                  >
                    Open study assistant <Icon name="arrow" size={14} />
                  </button>
                </div>
                <span className="promo-flower">✳</span>
              </div>
            </section>
            <footer className="page-footer">
              <span>
                MindVault <b>·</b> a personal knowledge studio
              </span>
              <span>Made for the curious.</span>
            </footer>
          </div>
        )}

        {page === "library" && (
          <div className="page-content library-page">
            <div className="page-heading-row">
              <div>
                <span className="eyebrow">YOUR PERSONAL ARCHIVE</span>
                <h1>
                  My library<span className="greeting-dot">.</span>
                </h1>
                <p className="page-subtitle">
                  All the material you've brought into your learning space.
                </p>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <button
                  className="outline-button"
                  type="button"
                  onClick={() => loadDocuments()}
                  disabled={documentsLoading}
                >
                  <Icon name="refresh" size={15} /> Refresh
                </button>
                <button
                  className="dark-button"
                  onClick={() => setModal("upload")}
                >
                  <Icon name="plus" size={16} /> Add material
                </button>
              </div>
            </div>
            <div className="library-toolbar">
              <div className="filter-tabs">
                {["All", "Ready", "Processing", "Failed"].map((filter) => (
                  <button
                    key={filter}
                    className={libraryFilter === filter ? "selected" : ""}
                    onClick={() => setLibraryFilter(filter)}
                  >
                    {filter}
                    <span>
                      {filter === "All"
                        ? documents.length
                        : filter === "Ready"
                          ? readyCount
                          : filter === "Processing"
                            ? processingCount
                            : documents.filter((doc) => doc.status === "FAILED")
                                .length}
                    </span>
                  </button>
                ))}
              </div>
              <div className="toolbar-actions">
                <div className="sort-wrap">
                  <button
                    className={`outline-button ${showSort ? "pressed" : ""}`}
                    onClick={() => setShowSort(!showSort)}
                  >
                    <Icon name="filter" size={15} /> Sort{" "}
                    <Icon name="chevron" size={13} />
                  </button>
                  {showSort && (
                    <div className="sort-menu">
                      <button
                        onClick={() => {
                          setSortOrder("recent");
                          setShowSort(false);
                        }}
                      >
                        Recently added
                      </button>
                      <button
                        onClick={() => {
                          setSortOrder("az");
                          setShowSort(false);
                        }}
                      >
                        Name A–Z
                      </button>
                    </div>
                  )}
                </div>
                <div className="view-switch">
                  <button
                    className={viewMode === "grid" ? "active" : ""}
                    onClick={() => setViewMode("grid")}
                    aria-label="Grid view"
                  >
                    <Icon name="grid" size={16} />
                  </button>
                  <button
                    className={viewMode === "list" ? "active" : ""}
                    onClick={() => setViewMode("list")}
                    aria-label="List view"
                  >
                    <Icon name="library" size={16} />
                  </button>
                </div>
              </div>
            </div>
            {documentsLoading ? (
              <div className="empty-state" role="status">
                <div className="empty-illustration">
                  <Icon name="clock" size={28} />
                </div>
                <h3>Loading your library</h3>
                <p>Retrieving your documents from your MindVault account.</p>
              </div>
            ) : documentsError ? (
              <div className="empty-state" role="alert">
                <div className="empty-illustration">
                  <Icon name="info" size={28} />
                </div>
                <h3>We couldn't load your library</h3>
                <p>{documentsError}</p>
                <button
                  className="outline-button"
                  onClick={() => loadDocuments()}
                >
                  Try again
                </button>
              </div>
            ) : filteredDocuments.length === 0 ? (
              <div className="empty-state">
                <div className="empty-illustration">
                  <Icon
                    name={documents.length === 0 ? "library" : "search"}
                    size={28}
                  />
                </div>
                <h3>
                  {documents.length === 0
                    ? "Your library is ready"
                    : "No documents found"}
                </h3>
                <p>
                  {documents.length === 0
                    ? "There are no documents in this account yet. Add a PDF or TXT file to get started."
                    : "Try a different search or filter, or add a new PDF or TXT file."}
                </p>
                {documents.length === 0 ? (
                  <button
                    className="dark-button"
                    onClick={() => setModal("upload")}
                  >
                    Add your first document <Icon name="arrow" size={15} />
                  </button>
                ) : (
                  <button
                    className="outline-button"
                    onClick={() => {
                      setQuery("");
                      setLibraryFilter("All");
                    }}
                  >
                    Clear filters
                  </button>
                )}
              </div>
            ) : (
              <div
                className={`library-grid ${viewMode === "list" ? "library-list" : ""}`}
              >
                {filteredDocuments.map((doc) => (
                  <article className="library-card" key={doc.id}>
                    <div className="library-card-cover">
                      <DocumentCover
                        doc={doc}
                        onClick={() => openDocument(doc)}
                      />
                      <button
                        className="card-more"
                        onClick={() => {
                          setActiveDocId(doc.id);
                          setModal("doc-actions");
                        }}
                        aria-label={`More actions for ${doc.title}`}
                      >
                        <Icon name="dots" size={17} />
                      </button>
                    </div>
                    <div className="library-card-body">
                      <div className="library-card-meta">
                        <span>{doc.category}</span>
                        <StatusPill status={doc.status} />
                      </div>
                      <button
                        className="document-title-button"
                        onClick={() => openDocument(doc)}
                      >
                        {doc.title}
                      </button>
                      <p>{doc.summary}</p>
                      <div className="tag-row">
                        {(doc.tags || []).slice(0, 2).map((tag) => (
                          <span key={tag}>{tag}</span>
                        ))}
                      </div>
                      <div className="library-card-bottom">
                        <span>
                          {doc.type} · {doc.size} · {doc.date}
                        </span>
                        <button
                          className="round-arrow"
                          onClick={() => openDocument(doc)}
                          aria-label="Open document"
                        >
                          <Icon name="arrow" size={15} />
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
            <div className="library-bottom-note">
              <Icon name="info" size={15} />
              <span>
                PDF and TXT files · Up to 10 MB per file · Your material stays
                in your personal library.
              </span>
            </div>
            <footer className="page-footer">
              <span>
                MindVault <b>·</b> a personal knowledge studio
              </span>
              <span>{documents.length} items in your library</span>
            </footer>
          </div>
        )}

        {page === "document" && activeDoc && (
          <div className="page-content document-page">
            <div className="document-toolbar">
              <button
                className="back-button"
                onClick={() => navigate("library")}
              >
                <Icon name="back" size={17} /> Back to library
              </button>
              <div className="document-toolbar-actions">
                <button
                  className="outline-button"
                  onClick={() => startChatAbout(activeDoc)}
                >
                  <Icon name="sparkles" size={15} /> Ask about this
                </button>
                <button
                  className="icon-button"
                  onClick={() => setModal("doc-actions")}
                  aria-label="Document actions"
                >
                  <Icon name="dots" />
                </button>
              </div>
            </div>
            <div className="document-workspace">
              <article className="document-reading-pane">
                <div
                  className={`document-banner banner-${activeDoc.accent || "lavender"}`}
                >
                  <div className="banner-content">
                    <span className="eyebrow">
                      {activeDoc.category || "STUDY MATERIAL"} ·{" "}
                      {activeDoc.type}
                    </span>
                    <h1>{activeDoc.title}</h1>
                    <p>
                      {activeDoc.pages
                        ? `${activeDoc.pages} pages`
                        : "Recently added"}{" "}
                      <i /> {activeDoc.size} <i /> Added{" "}
                      {activeDoc.date.toLowerCase()}
                    </p>
                  </div>
                  <div className="banner-cover-mini">
                    <DocumentCover
                      doc={activeDoc}
                      compact
                      onClick={() =>
                        setToast("You are already viewing this document.")
                      }
                    />
                  </div>
                </div>
                <div className="document-article-content">
                  <div className="article-status-row">
                    <StatusPill status={activeDoc.status} />
                    <span>
                      Last updated {activeDoc.processedAt || activeDoc.date}
                    </span>
                  </div>
                  <div className="article-section-label">
                    <span>01</span>
                    <span>AI-GENERATED OVERVIEW</span>
                  </div>
                  <h2>A quick understanding</h2>
                  <p className="article-lead">
                    {activeDoc.summary ||
                      "Your document summary will appear here once processing is complete."}
                  </p>
                  <div className="article-divider" />
                  <div className="article-section-label">
                    <span>02</span>
                    <span>FROM YOUR MATERIAL</span>
                  </div>
                  <h2>Explore the content</h2>
                  <div className="source-text">
                    {activeDoc.content ? (
                      activeDoc.content
                        .split("\n\n")
                        .map((paragraph, index) => (
                          <p key={index}>{paragraph}</p>
                        ))
                    ) : (
                      <p>
                        The current library API provides document summaries and
                        metadata. A full-text reading endpoint is not connected
                        yet.
                      </p>
                    )}
                  </div>
                  <div className="article-endnote">
                    <span className="endnote-mark">
                      <LogoMark small />
                    </span>
                    <div>
                      <b>Keep exploring</b>
                      <span>
                        Ask the Study Assistant to explain a concept or make a
                        connection.
                      </span>
                    </div>
                    <button
                      className="text-button"
                      onClick={() => startChatAbout(activeDoc)}
                    >
                      Ask a question <Icon name="arrow" size={14} />
                    </button>
                  </div>
                </div>
              </article>
              <aside className="document-inspector">
                <div className="inspector-block">
                  <span className="eyebrow">DOCUMENT DETAILS</span>
                  <h3>At a glance</h3>
                  <div className="detail-row">
                    <span>File type</span>
                    <b>{activeDoc.type}</b>
                  </div>
                  <div className="detail-row">
                    <span>File size</span>
                    <b>{activeDoc.size}</b>
                  </div>
                  <div className="detail-row">
                    <span>Length</span>
                    <b>
                      {activeDoc.pages
                        ? `${activeDoc.pages} pages`
                        : "Text file"}
                    </b>
                  </div>
                  <div className="detail-row">
                    <span>Added</span>
                    <b>{activeDoc.date}</b>
                  </div>
                  <div className="detail-row">
                    <span>Status</span>
                    <StatusPill status={activeDoc.status} />
                  </div>
                </div>
                <div className="inspector-divider" />
                <div className="inspector-block">
                  <span className="eyebrow">TOPIC TAGS</span>
                  <h3>Ideas inside</h3>
                  <div className="inspector-tags">
                    {(activeDoc.tags || []).map((tag) => (
                      <span key={tag}>{tag}</span>
                    ))}
                  </div>
                </div>
                <div className="inspector-divider" />
                <div className="inspector-quote">
                  <span>✳</span>
                  <p>
                    “Understanding grows when ideas have somewhere to connect.”
                  </p>
                  <small> A NOTE TO YOUR FUTURE SELF</small>
                </div>
                <div className="inspector-actions">
                  <button
                    className="outline-button full-button"
                    onClick={() => startChatAbout(activeDoc)}
                  >
                    <Icon name="message" size={15} /> Ask the assistant
                  </button>
                  <button
                    className="danger-text-button"
                    onClick={() => setModal("delete")}
                  >
                    <Icon name="trash" size={14} /> Remove document
                  </button>
                </div>
              </aside>
            </div>
            <footer className="page-footer">
              <span>
                MindVault <b>·</b> document view
              </span>
              <span>Content-first reading</span>
            </footer>
          </div>
        )}

        {page === "assistant" && (
          <div className="page-content assistant-page">
            <div className="assistant-heading">
              <div>
                <span className="eyebrow">THINK WITH YOUR MATERIAL</span>
                <h1>
                  Study assistant<span className="greeting-dot">.</span>
                </h1>
                <p className="page-subtitle">
                  A little more clarity, grounded in what you've collected.
                </p>
              </div>
              <div className="assistant-status">
                <span className="status-orb">
                  <Icon name="sparkles" size={17} />
                </span>
                <div>
                  <b>Material-aware</b>
                  <small>Answers with source references</small>
                </div>
              </div>
            </div>
            <div className="assistant-layout">
              <section className="chat-panel">
                <div className="chat-topline">
                  <div>
                    <span className="chat-live-dot" /> <b>New conversation</b>
                    <span className="chat-top-sep">/</span>
                    <span>"All ready documents"</span>
                  </div>
                  <button
                    className="subtle-icon-button"
                    onClick={() => {
                      setChatMessages(INITIAL_CHAT);
                      setToast("Conversation cleared.");
                    }}
                    title="New conversation"
                  >
                    <Icon name="refresh" size={16} />
                  </button>
                </div>
                {chatMessages.length === 1 ? (
                  <div className="chat-welcome">
                    <div className="chat-welcome-icon">
                      <Icon name="sparkles" size={24} />
                    </div>
                    <span className="eyebrow">A SPACE TO THINK OUT LOUD</span>
                    <h2>
                      What are you trying
                      <br />
                      to <em>understand?</em>
                    </h2>
                    <p>
                      Ask a question about your uploaded material. I'll point
                      you back to the sources that help explain it.
                    </p>
                    {settings.tips && (
                      <div className="suggestion-grid">
                        <button
                          onClick={() =>
                            sendChat(
                              "Explain paging and virtual memory in simple terms.",
                            )
                          }
                        >
                          {" "}
                          <span>01</span>
                          <b>Explain a concept</b>
                          <small>Make a difficult idea easier to grasp</small>
                          <Icon name="arrow" size={15} />
                        </button>
                        <button
                          onClick={() =>
                            sendChat(
                              "Compare time-based and update-triggered cache invalidation.",
                            )
                          }
                        >
                          {" "}
                          <span>02</span>
                          <b>Compare two ideas</b>
                          <small>Understand what makes them different</small>
                          <Icon name="arrow" size={15} />
                        </button>
                        <button
                          onClick={() =>
                            sendChat(
                              "Give me the key takeaways from my study material.",
                            )
                          }
                        >
                          {" "}
                          <span>03</span>
                          <b>Find the key points</b>
                          <small>Get to the heart of a topic</small>
                          <Icon name="arrow" size={15} />
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="chat-thread">
                    {chatMessages.map((message) => (
                      <div
                        className={`chat-message ${message.role}`}
                        key={message.id}
                      >
                        <div className="message-avatar">
                          {message.role === "assistant" ? (
                            <LogoMark small />
                          ) : (
                            userInitials
                          )}
                        </div>
                        <div className="message-body">
                          <div className="message-meta">
                            <b>
                              {message.role === "assistant"
                                ? "MindVault assistant"
                                : "You"}
                            </b>
                            <span>{message.time}</span>
                            {message.demo && (
                              <span className="demo-answer-label">
                                PREVIEW ANSWER
                              </span>
                            )}
                          </div>
                          <div className="message-text">
                            {message.text
                              .split("\n\n")
                              .map((paragraph, index) => (
                                <p key={index}>{paragraph}</p>
                              ))}
                          </div>
                          {message.sources?.length > 0 && (
                            <div className="message-sources">
                              <span className="source-label">SOURCES</span>
                              {message.sources.map((source) => (
                                <button
                                  className="source-chip"
                                  key={source.sourceId}
                                  onClick={() => openSource(source)}
                                >
                                  <span>[{source.sourceId}]</span>
                                  <Icon name="file" size={13} />
                                  {source.fileName}
                                  <Icon name="external" size={12} />
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                    {chatBusy && (
                      <div className="chat-message assistant">
                        <div className="message-avatar">
                          <LogoMark small />
                        </div>
                        <div className="message-body">
                          <div className="message-meta">
                            <b>MindVault assistant</b>
                            <span>Thinking</span>
                          </div>
                          <div className="thinking-indicator">
                            <i />
                            <i />
                            <i />
                            <span>Finding relevant material…</span>
                          </div>
                        </div>
                      </div>
                    )}
                    <div ref={chatEndRef} />
                  </div>
                )}
                <div className="chat-composer-wrap">
                  <div className="chat-composer">
                    <textarea
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          sendChat();
                        }
                      }}
                      placeholder="Ask something about your material…"
                      rows={2}
                    />
                    <div className="composer-bottom">
                      <div className="composer-scope">
                        <Icon name="layers" size={14} />
                        <span>All ready documents</span>
                        <span className="scope-divider" />
                        <span>Grounded in your library</span>
                      </div>
                      <button
                        className="send-button"
                        onClick={() => sendChat()}
                        disabled={!chatInput.trim() || chatBusy}
                        aria-label="Send message"
                      >
                        <Icon name="send" size={17} />
                      </button>
                    </div>
                  </div>
                  <p className="composer-disclaimer">
                    The assistant will answer using the material in your
                    library.
                  </p>
                </div>
              </section>
              <aside className="assistant-side-panel">
                <div className="side-panel-block">
                  <span className="eyebrow">YOUR SOURCES</span>
                  <h3>Ready to explore</h3>
                  <p>
                    Each question searches across your ready documents. The
                    current backend does not yet offer a per-document retrieval
                    filter.
                  </p>
                  <div className="source-select-row">
                    <span className="source-select-icon all-icon">
                      <Icon name="layers" size={15} />
                    </span>
                    <span>
                      <b>All documents</b>
                      <small>{readyCount} ready materials</small>
                    </span>
                    <Icon name="checkCircle" size={16} />
                  </div>
                  {documents
                    .filter((doc) => doc.status === "READY")
                    .slice(0, 4)
                    .map((doc) => (
                      <div className="source-select-row" key={doc.id}>
                        <span
                          className={`source-select-icon file-${doc.accent || "lavender"}`}
                        >
                          <Icon name="file" size={15} />
                        </span>
                        <span>
                          <b>{doc.title}</b>
                          <small>
                            {doc.type} · {doc.status}
                          </small>
                        </span>
                      </div>
                    ))}
                  {readyCount === 0 && (
                    <p className="muted">
                      Upload a document and wait for it to become Ready before
                      asking questions.
                    </p>
                  )}
                </div>
                <div className="side-panel-divider" />
                <div className="assistant-tip">
                  <div className="tip-icon">
                    <Icon name="sparkleSmall" size={16} />
                  </div>
                  <span className="eyebrow">A BETTER QUESTION</span>
                  <h3>Get more from your material.</h3>
                  <p>
                    Try asking for an example, a comparison, or an explanation
                    of a specific term. The clearer the question, the more
                    useful the answer.
                  </p>
                </div>
                <div className="source-integrity">
                  <Icon name="info" size={15} />
                  <span>
                    Source references identify the document and chunk used to
                    ground the answer.
                  </span>
                </div>
              </aside>
            </div>
            <footer className="page-footer">
              <span>
                MindVault <b>·</b> study assistant
              </span>
              <span>Clear answers, connected to your sources.</span>
            </footer>
          </div>
        )}

        {page === "settings" && (
          <div className="page-content settings-page">
            <div className="page-heading-row">
              <div>
                <span className="eyebrow">MAKE THIS SPACE YOURS</span>
                <h1>
                  Settings<span className="greeting-dot">.</span>
                </h1>
                <p className="page-subtitle">
                  A few preferences for a more comfortable workspace.
                </p>
              </div>
            </div>
            <div className="settings-layout">
              <aside className="settings-nav">
                <button className="active">
                  <Icon name="user" size={16} /> Account
                </button>
                <button
                  onClick={() =>
                    setToast(
                      "Appearance preferences are available in this preview.",
                    )
                  }
                >
                  <Icon name="sun" size={16} /> Appearance
                </button>
                <button
                  onClick={() =>
                    setToast(
                      "Notification preferences are available in this preview.",
                    )
                  }
                >
                  <Icon name="message" size={16} /> Notifications
                </button>
              </aside>
              <section className="settings-content">
                <div className="settings-section">
                  <span className="eyebrow">YOUR PROFILE</span>
                  <h2>Account details</h2>
                  <p className="settings-description">
                    The basics associated with your personal learning space.
                  </p>
                  <div className="profile-edit-row">
                    <div className="large-avatar">{userInitials}</div>
                    <div>
                      <b>{userDisplayName}</b>
                      <span>Personal workspace</span>
                    </div>
                    <button
                      className="outline-button"
                      onClick={() =>
                        setToast(
                          "Profile editing will be connected in the full application.",
                        )
                      }
                    >
                      Edit profile
                    </button>
                  </div>
                  <div className="settings-field">
                    <label>Name</label>
                    <input value={currentUser?.name || ""} readOnly />
                  </div>
                  <div className="settings-field">
                    <label>Email address</label>
                    <input value={currentUser?.email || ""} readOnly />
                  </div>
                </div>
                <div className="settings-divider" />
                <div className="settings-section">
                  <span className="eyebrow">WORKSPACE PREFERENCES</span>
                  <h2>Make it comfortable</h2>
                  <div className="preference-row">
                    <div>
                      <b>Compact library view</b>
                      <span>
                        Use slightly tighter spacing when browsing documents.
                      </span>
                    </div>
                    <button
                      className={`toggle ${settings.compact ? "on" : ""}`}
                      onClick={() =>
                        setSettings((s) => ({ ...s, compact: !s.compact }))
                      }
                      aria-pressed={settings.compact}
                    >
                      <span />
                    </button>
                  </div>
                  <div className="preference-row">
                    <div>
                      <b>Helpful prompts</b>
                      <span>
                        Show suggested questions in the Study Assistant.
                      </span>
                    </div>
                    <button
                      className={`toggle ${settings.tips ? "on" : ""}`}
                      onClick={() =>
                        setSettings((s) => ({ ...s, tips: !s.tips }))
                      }
                      aria-pressed={settings.tips}
                    >
                      <span />
                    </button>
                  </div>
                  <div className="preference-row">
                    <div>
                      <b>Product updates</b>
                      <span>
                        Receive occasional updates about improvements.
                      </span>
                    </div>
                    <button
                      className={`toggle ${settings.email ? "on" : ""}`}
                      onClick={() =>
                        setSettings((s) => ({ ...s, email: !s.email }))
                      }
                      aria-pressed={settings.email}
                    >
                      <span />
                    </button>
                  </div>
                </div>
                <div className="settings-divider" />
                <div className="settings-section signout-section">
                  <div>
                    <span className="eyebrow">SESSION</span>
                    <h2>Your account</h2>
                    <p className="settings-description">
                      You are signed in to your MindVault account.
                    </p>
                  </div>
                  <button
                    className="outline-button"
                    onClick={() => {
                      signOut();
                    }}
                  >
                    {" "}
                    <Icon name="logout" size={15} /> Sign out
                  </button>
                </div>
              </section>
            </div>
            <footer className="page-footer">
              <span>
                MindVault <b>·</b> preferences
              </span>
              <span>Thoughtful by design.</span>
            </footer>
          </div>
        )}
      </main>

      {mobileNav && (
        <button
          className="mobile-scrim"
          onClick={() => setMobileNav(false)}
          aria-label="Close navigation"
        />
      )}

      {modal === "upload" && (
        <Modal onClose={() => setModal(null)} wide>
          <div className="modal-heading">
            <span className="modal-icon">
              <Icon name="upload" size={20} />
            </span>
            <span className="eyebrow">ADD TO YOUR LIBRARY</span>
            <h2>Bring your material in.</h2>
            <p>
              Start with a PDF or a plain-text file. Your learning archive will
              take it from there.
            </p>
          </div>
          <div
            className="upload-dropzone"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (!uploadBusy) handleFiles(e.dataTransfer.files);
            }}
          >
            <div className="upload-illustration">
              <div className="upload-page page-back">
                <Icon name="file" size={20} />
              </div>
              <div className="upload-page page-front">
                <Icon name="upload" size={21} />
              </div>
              <span className="upload-spark">✳</span>
            </div>
            <h3>Drop your files here</h3>
            <p>or choose something from your computer</p>
            <button
              className="dark-button"
              type="button"
              disabled={uploadBusy}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploadBusy ? "Uploading…" : "Browse files"}{" "}
              <Icon name="arrow" size={15} />
            </button>
            {uploadBusy && (
              <p className="muted" role="status" aria-live="polite">
                {uploadProgress || "Uploading your material…"}
              </p>
            )}
            <input
              ref={fileInputRef}
              className="visually-hidden"
              type="file"
              accept=".pdf,.txt,application/pdf,text/plain"
              multiple
              disabled={uploadBusy}
              onChange={(e) => handleFiles(e.target.files)}
            />
          </div>
          <div className="upload-supported">
            <div>
              <Icon name="pdf" size={17} />
              <span>
                <b>PDF documents</b>
                <small>Study guides, lecture notes, research</small>
              </span>
            </div>
            <div>
              <Icon name="file" size={17} />
              <span>
                <b>Plain text</b>
                <small>TXT files and written notes</small>
              </span>
            </div>
            <span className="upload-limit">MAX 10 MB EACH</span>
          </div>
          <p className="modal-footnote">
            <Icon name="info" size={14} /> Uploads are processed by MindVault.
            Text-based PDFs and plain TXT files are supported; scanned or
            image-only PDFs cannot currently be processed.
          </p>
        </Modal>
      )}

      {modal === "doc-actions" && activeDoc && (
        <Modal onClose={() => setModal(null)}>
          <div className="modal-heading compact-modal-heading">
            <span className="eyebrow">DOCUMENT OPTIONS</span>
            <h2>{activeDoc.title}</h2>
            <p>Choose what you'd like to do with this item.</p>
          </div>
          <div className="action-list">
            <button
              onClick={() => {
                setModal(null);
                openDocument(activeDoc);
              }}
            >
              <Icon name="file" size={17} />
              <span>
                <b>Open document</b>
                <small>View its summary and details</small>
              </span>
              <Icon name="arrow" size={15} />
            </button>
            <button
              onClick={() => {
                setModal(null);
                startChatAbout(activeDoc);
              }}
            >
              <Icon name="sparkles" size={17} />
              <span>
                <b>Ask the assistant</b>
                <small>Explore this material with a question</small>
              </span>
              <Icon name="arrow" size={15} />
            </button>
            {activeDoc.status === "FAILED" && (
              <button onClick={() => retryDocument(activeDoc.id)}>
                <Icon name="refresh" size={17} />
                <span>
                  <b>Try processing again</b>
                  <small>Restart document preparation</small>
                </span>
                <Icon name="arrow" size={15} />
              </button>
            )}
            <button
              className="action-danger"
              onClick={() => setModal("delete")}
            >
              <Icon name="trash" size={17} />
              <span>
                <b>Remove from library</b>
                <small>
                  Local preview action only — backend deletion is not connected
                  yet
                </small>
              </span>
              <Icon name="arrow" size={15} />
            </button>
          </div>
        </Modal>
      )}

      {modal === "delete" && activeDoc && (
        <Modal onClose={() => setModal(null)}>
          <div className="delete-modal-icon">
            <Icon name="trash" size={21} />
          </div>
          <div className="modal-heading compact-modal-heading">
            <span className="eyebrow">REMOVE DOCUMENT</span>
            <h2>Are you sure?</h2>
            <p>
              <b>{activeDoc.title}</b> will be removed from this local preview
              only. This won't affect your real backend.
            </p>
          </div>
          <div className="modal-actions">
            <button className="outline-button" onClick={() => setModal(null)}>
              Keep document
            </button>
            <button
              className="danger-button"
              onClick={() => deleteDocument(activeDoc.id)}
            >
              Remove document
            </button>
          </div>
        </Modal>
      )}

      {selectedSource && (
        <Modal onClose={() => setSelectedSource(null)}>
          <div className="source-modal-head">
            <span className="source-modal-icon">
              <Icon name="file" size={19} />
            </span>
            <div>
              <span className="eyebrow">SOURCE {selectedSource.sourceId}</span>
              <h2>{selectedSource.fileName}</h2>
            </div>
          </div>
          <div className="source-meta-grid">
            <div>
              <span>Chunk</span>
              <b>{selectedSource.chunkIndex}</b>
            </div>
            <div>
              <span>Similarity</span>
              <b>{(selectedSource.similarity * 100).toFixed(0)}%</b>
            </div>
            <div>
              <span>Reference</span>
              <b>[{selectedSource.sourceId}]</b>
            </div>
          </div>
          <div className="source-excerpt">
            <span className="eyebrow">SOURCE NOTE</span>
            <p>
              The chat API returns the matched document, chunk number and
              similarity score, but does not include the chunk text. Open the
              document summary to review the available details.
            </p>
          </div>
          <button
            className="dark-button full-button"
            onClick={() => {
              const doc = documents.find(
                (item) => item.id === selectedSource.fileId,
              );
              setSelectedSource(null);
              if (doc) openDocument(doc);
            }}
          >
            Open source document <Icon name="arrow" size={15} />
          </button>
        </Modal>
      )}

      {toast && (
        <div className="toast-message">
          <span>
            <Icon name="checkCircle" size={17} />
          </span>
          {toast}
          <button onClick={() => setToast("")} aria-label="Dismiss">
            <Icon name="close" size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

const styles = `
@import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Playfair+Display:ital,wght@0,500;0,600;1,500;1,600&display=swap');
:root{font-family:'DM Sans',Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#272b30;background:#f6f5f0;font-synthesis:none;text-rendering:optimizeLegibility;-webkit-font-smoothing:antialiased;--ink:#272b30;--muted:#858982;--line:#e8e7df;--paper:#fffefa;--canvas:#f6f5f0;--accent:#6e719f;--accent-dark:#4e527f;--mint:#dcebe3;--serif:'Playfair Display',Georgia,serif}
*{box-sizing:border-box}html,body,#root{margin:0;min-height:100%;width:100%;max-width:none;padding:0;text-align:left}body{display:block;min-width:320px;background:var(--canvas)}button,input,textarea,select{font:inherit}button{cursor:pointer}button:focus-visible,input:focus-visible,textarea:focus-visible,select:focus-visible{outline:3px solid #a6acd5;outline-offset:2px}button:disabled{opacity:.5;cursor:not-allowed}.mv-shell{min-height:100vh;background:var(--canvas);color:var(--ink)}.logo-mark{width:26px;height:26px;display:inline-grid;grid-template-columns:1fr 1fr;gap:2px;padding:5px;border-radius:8px;background:#555b84;transform:rotate(-4deg);flex:0 0 auto}.logo-mark span{background:#f3f0e5;border-radius:2px}.logo-mark span:nth-child(2),.logo-mark span:nth-child(3){opacity:.65}.logo-mark-small{width:18px;height:18px;padding:4px;border-radius:5px;gap:1.5px}.brand-name{font-size:19px;font-weight:700;letter-spacing:-.8px}.brand-beta{font-size:8px;letter-spacing:1px;color:#8b8c82;border:1px solid #e5e3d9;padding:3px 5px;border-radius:4px;margin-left:2px}.eyebrow{font-size:9px;letter-spacing:1.5px;font-weight:700;color:#999b91;display:block}.muted,.page-subtitle{color:#858982}.sidebar{width:238px;position:fixed;inset:0 auto 0 0;background:#f1f0e9;border-right:1px solid #e7e6de;display:flex;flex-direction:column;padding:27px 17px 18px;z-index:40}.sidebar-brand{display:flex;align-items:center;gap:9px;padding:0 10px 29px}.new-content-button{width:100%;height:43px;background:#555b84;color:white;border:0;border-radius:8px;display:flex;align-items:center;gap:10px;padding:0 12px;font-size:12px;font-weight:600;box-shadow:0 3px 8px #42486b20;margin-bottom:31px}.new-content-button:hover,.dark-button:hover{background:#41476e;transform:translateY(-1px)}kbd{font:10px 'DM Sans',sans-serif;color:#a8aaa3;background:#ffffff20;padding:3px 5px;border-radius:4px;margin-left:auto}.side-section-label{font-size:9px;letter-spacing:1.4px;font-weight:700;color:#a2a49b;padding:0 11px 10px}.main-nav{display:flex;flex-direction:column;gap:4px}.nav-item{height:40px;width:100%;padding:0 11px;border:0;background:transparent;color:#777c75;display:flex;align-items:center;gap:11px;border-radius:7px;text-align:left;font-size:12px;font-weight:500;transition:background .18s,color .18s}.nav-item:hover{background:#e9e8e0;color:#353945}.nav-item.active{background:#e3e4e1;color:#3f456d;font-weight:700}.nav-count{margin-left:auto;font-size:10px;color:#999b91;background:#f8f7f2;padding:3px 6px;border-radius:5px}.sidebar-divider{height:1px;background:#e2e1d9;margin:23px 5px 19px}.side-label-row{display:flex;align-items:center;justify-content:space-between}.tiny-icon-button,.subtle-icon-button{border:0;background:transparent;color:#9a9d94;padding:4px;display:grid;place-items:center}.recent-nav{display:flex;flex-direction:column;gap:3px}.recent-item{display:flex;align-items:center;gap:8px;height:34px;padding:0 8px;border:0;background:transparent;border-radius:6px;color:#71766f;text-align:left}.recent-item:hover{background:#e8e7df}.recent-file{width:21px;height:21px;border-radius:5px;display:grid;place-items:center;flex:0 0 auto}.file-lavender{background:#e9e6f5;color:#7175a3}.file-peach{background:#f8e9df;color:#b47c5e}.file-sage{background:#e2eee6;color:#658a76}.file-blue{background:#e1eaf3;color:#6486a8}.file-rose{background:#f4e5e7;color:#a8747e}.file-sand{background:#eee9dc;color:#9c8760}.recent-title{font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.sidebar-bottom{margin-top:auto;position:relative}.storage-note{display:flex;gap:9px;padding:12px 10px;margin-bottom:12px;border-radius:8px;background:#e9e9e2}.storage-icon{width:27px;height:27px;border-radius:7px;background:#f7f6ef;display:grid;place-items:center;color:#767d9b}.storage-note div{display:flex;flex-direction:column;gap:3px}.storage-note b{font-size:10px}.storage-note span:not(.storage-icon){font-size:9px;color:#92958d}.sidebar-bottom>.nav-item{margin-bottom:8px}.profile-button{width:100%;display:flex;align-items:center;gap:9px;padding:10px 8px;border:0;border-top:1px solid #e1e0d8;background:transparent;text-align:left;color:#6c706b}.avatar,.top-avatar,.large-avatar{display:grid;place-items:center;border-radius:50%;background:#d8e4da;color:#536d5d;font-weight:700;letter-spacing:.2px}.avatar{width:29px;height:29px;font-size:9px}.profile-meta{display:flex;flex-direction:column;gap:2px;flex:1}.profile-meta b{font-size:10px;color:#3a3e3a}.profile-meta small{font-size:9px;color:#999b93}.profile-popover{position:absolute;bottom:58px;left:8px;right:8px;z-index:60;background:#fffefa;border:1px solid var(--line);box-shadow:0 12px 32px #31352b18;border-radius:9px;padding:5px}.profile-popover button{width:100%;height:34px;display:flex;align-items:center;gap:8px;padding:0 9px;border:0;background:transparent;text-align:left;font-size:11px;color:#62675f;border-radius:6px}.profile-popover button:hover{background:#f4f3ed}.main-area{margin-left:238px;min-height:100vh}.topbar{height:68px;position:sticky;top:0;z-index:25;background:#f8f7f2eF;backdrop-filter:blur(16px);border-bottom:1px solid #e9e8e0;display:flex;align-items:center;justify-content:space-between;padding:0 43px}.topbar-left,.topbar-actions,.breadcrumbs{display:flex;align-items:center}.breadcrumbs{gap:10px;font-size:10px;color:#a1a39a}.breadcrumbs b{font-weight:600;color:#656b65}.topbar-actions{gap:11px}.global-search{width:238px;height:34px;border:1px solid #e8e7df;background:#fffefa;border-radius:7px;padding:0 9px;display:flex;align-items:center;gap:7px;color:#a3a59c}.global-search input{border:0;outline:0;min-width:0;flex:1;background:transparent;font-size:10px;color:var(--ink)}.global-search input::placeholder{color:#a7aaa1}.global-search kbd{background:#f2f1eb;color:#9da096;border:1px solid #eae9e2}.topbar-upload{height:34px;padding:0 12px;border:1px solid #e3e2da;background:#fffefa;border-radius:7px;color:#5c625d;display:flex;align-items:center;gap:7px;font-size:10px;font-weight:600}.topbar-upload:hover,.outline-button:hover{border-color:#c5c7d9;color:#4f5480;background:#fff}.top-avatar{width:30px;height:30px;border:0;font-size:9px}.mobile-menu-button{display:none}.page-content{max-width:1430px;margin:0 auto;padding:35px 43px 24px}.greeting-row,.page-heading-row,.assistant-heading{display:flex;align-items:flex-end;justify-content:space-between;gap:20px}.greeting-row h1,.page-heading-row h1,.assistant-heading h1{font-family:var(--serif);font-size:34px;line-height:1.2;letter-spacing:-.9px;font-weight:500;margin:9px 0 7px;color:#292d33}.greeting-dot{color:#777ba7}.page-subtitle{font-size:11px;margin:0;line-height:1.65}.greeting-mark{display:flex;align-items:center;gap:8px;color:#a8a28c;margin:0 7px 6px}.greeting-mark span{font-size:28px}.greeting-mark small{font-size:8px;line-height:1.5;letter-spacing:1px;font-weight:700}.dashboard-hero{margin-top:27px;min-height:260px;border-radius:12px;background:#e8e9e3;position:relative;overflow:hidden;display:grid;grid-template-columns:1.02fr .98fr}.hero-copy{padding:31px 38px;position:relative;z-index:2}.hero-label{display:inline-flex;align-items:center;gap:6px;font-size:8px;letter-spacing:1.3px;font-weight:700;color:#6f7396;background:#ffffff85;padding:7px 9px;border-radius:4px}.hero-copy h2{font-family:var(--serif);font-size:36px;line-height:1.11;letter-spacing:-1px;font-weight:500;margin:17px 0 10px;color:#33373a}.hero-copy h2 em,.promo-copy h3 em,.chat-welcome h2 em{font-weight:500;color:#73779e}.hero-copy p{font-size:11px;line-height:1.8;color:#777d76;max-width:390px;margin:0 0 17px}.dark-button,.primary-button{border:0;border-radius:7px;background:#555b84;color:#fff;height:38px;padding:0 15px;display:inline-flex;align-items:center;justify-content:center;gap:10px;font-size:10px;font-weight:600;transition:.18s ease}.hero-footnote{font-size:9px;color:#858980;display:flex;align-items:center;gap:7px;margin-top:17px}.pulse-dot,.chat-live-dot{width:6px;height:6px;background:#79a38c;border-radius:50%;display:inline-block;box-shadow:0 0 0 3px #79a38c20}.hero-visual{min-height:260px;position:relative;overflow:hidden}.hero-sun{position:absolute;width:240px;height:240px;border-radius:50%;background:#d7d4e4;right:12%;top:4%;opacity:.8}.hero-image{position:absolute;width:65%;height:80%;right:12%;top:12%;border-radius:8px 8px 32px 8px;overflow:hidden;transform:rotate(2deg);box-shadow:0 15px 25px #30343822}.hero-image:after{content:'';position:absolute;inset:0;background:linear-gradient(135deg,#5a5f8b20,#252b3525)}.hero-image img{width:100%;height:100%;object-fit:cover}.floating-note{position:absolute;background:#fffefa;box-shadow:0 8px 22px #363c3b20;border-radius:7px;padding:9px 12px;display:flex;align-items:center;gap:8px;min-width:145px}.floating-note div{display:flex;flex-direction:column;gap:3px}.floating-note b{font-size:9px}.floating-note small{font-size:8px;color:#969990}.note-icon{width:25px;height:25px;border-radius:6px;display:grid;place-items:center}.note-lilac{background:#eceaf5;color:#777ba4}.note-mint{background:#e1eee5;color:#6f917b}.note-one{right:54%;top:25%;transform:rotate(-3deg)}.note-two{right:4%;bottom:17%;transform:rotate(2deg)}.hero-number{position:absolute;bottom:13px;left:17px;color:#8d9189;font-size:9px;letter-spacing:1px}.hero-number span{color:#b5b7ae}.section-heading{display:flex;align-items:flex-end;justify-content:space-between}.dashboard-section-heading{margin:32px 0 15px}.section-heading h2{font-size:17px;letter-spacing:-.5px;margin:5px 0 0;font-weight:600}.subtle-link,.text-button{border:0;background:transparent;color:#666b91;font-size:10px;font-weight:600;display:inline-flex;align-items:center;gap:7px;padding:6px 0}.subtle-link:hover,.text-button:hover{color:#383f70}.recent-doc-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:15px}.recent-doc-card,.library-card{min-width:0;background:#fffefa;border:1px solid #e9e8e0;border-radius:9px;overflow:hidden;transition:box-shadow .2s,transform .2s}.recent-doc-card:hover,.library-card:hover{box-shadow:0 10px 26px #3a3b3010;transform:translateY(-2px)}.document-cover{border:0;width:100%;height:136px;display:block;position:relative;overflow:hidden;text-align:left;color:#fff;background:#7779a1;padding:15px;isolation:isolate}.document-cover img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:-2;transition:transform .45s}.document-cover:hover img{transform:scale(1.05)}.cover-shade{position:absolute;inset:0;background:linear-gradient(120deg,#273142a6,#252c3a30 65%,#252c3a90);z-index:-1}.cover-lavender{background:#7779a1}.cover-peach{background:#b58169}.cover-sage{background:#718a77}.cover-blue{background:#6484a0}.cover-rose{background:#9a707a}.cover-sand{background:#96835f}.cover-kicker{font-size:7px;letter-spacing:1.2px;text-transform:uppercase;color:#ffffffc7;display:block;max-width:75%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.cover-title{font-family:var(--serif);font-size:16px;line-height:1.15;display:block;max-width:75%;margin-top:17px;text-shadow:0 1px 5px #1e243c40}.cover-foot{position:absolute;bottom:11px;left:15px;right:15px;display:flex;justify-content:space-between;color:#ffffffc9;font-size:7px;letter-spacing:.4px}.cover-stamp{position:absolute;right:13px;top:12px;opacity:.8}.cover-compact{height:145px;width:106px;border-radius:5px;box-shadow:0 9px 22px #25263b28;transform:rotate(3deg)}.cover-compact .cover-title{font-size:13px}.recent-doc-info{padding:13px 14px 10px}.recent-doc-top,.library-card-meta{display:flex;align-items:center;justify-content:space-between;gap:7px}.recent-doc-top>span:first-child,.library-card-meta>span:first-child{font-size:8px;color:#969990;letter-spacing:.25px}.status-pill{white-space:nowrap;display:inline-flex;align-items:center;gap:5px;font-size:8px;font-weight:600;color:#6d907a;background:#e9f1eb;border-radius:20px;padding:4px 7px}.status-pill i{width:5px;height:5px;border-radius:50%;background:#79a889}.status-pill.processing{color:#9b8152;background:#f5f0df}.status-pill.processing i{background:#b99b5d;animation:pulse 1.5s infinite}.status-pill.pending{color:#8285a0;background:#ededf5}.status-pill.pending i{background:#888bac}.status-pill.failed{color:#a56f70;background:#f7e9e8}.status-pill.failed i{background:#c07c7c}@keyframes pulse{50%{opacity:.35}}.document-title-button{display:block;border:0;background:transparent;padding:0;text-align:left;color:#34383c;font-weight:600;font-size:11px;line-height:1.45;margin:9px 0 7px;width:100%}.document-title-button:hover{color:#676c99}.doc-meta-line{display:flex;align-items:center;gap:6px;color:#a0a29a;font-size:8px}.doc-meta-line i{width:3px;height:3px;background:#c6c7bf;border-radius:50%}.doc-card-footer{display:flex;align-items:center;justify-content:space-between;border-top:1px solid #efeee8;margin-top:11px;padding-top:8px}.tag-dot{font-size:8px;color:#7b819d;background:#f0f0f5;border-radius:4px;padding:4px 6px}.round-arrow{height:25px;width:25px;display:grid;place-items:center;border:1px solid #e9e8e1;border-radius:50%;background:#fffefa;color:#7d819e;transition:.15s}.round-arrow:hover{background:#555b84;color:#fff;border-color:#555b84;transform:rotate(-35deg)}.bottom-dashboard-row{display:grid;grid-template-columns:1.05fr .95fr;gap:15px;margin-top:16px}.library-progress-panel,.assistant-promo{border-radius:9px;background:#fffefa;border:1px solid #e9e8e0;padding:18px 20px;min-height:150px}.progress-panel-heading{display:flex;justify-content:space-between;align-items:center}.progress-panel-heading h3{font-size:13px;margin:5px 0 0}.panel-icon{width:29px;height:29px;display:grid;place-items:center;border-radius:7px;color:#777ba0;background:#efeff5}.library-stats{display:grid;grid-template-columns:repeat(3,1fr);margin:16px 0 12px}.library-stats div{display:flex;flex-direction:column;gap:3px;border-right:1px solid #eeede6;padding-left:12px}.library-stats div:first-child{padding-left:0}.library-stats div:last-child{border:0}.library-stats strong{font-size:19px;font-weight:500;letter-spacing:-.6px}.library-stats span{font-size:8px;color:#999c93}.progress-track{height:4px;background:#eeede7;border-radius:10px;overflow:hidden}.progress-track span{display:block;height:100%;background:#8ba68f;border-radius:10px;transition:width .3s}.progress-caption{display:flex;justify-content:space-between;margin-top:6px;font-size:8px;color:#9da097}.progress-caption b{color:#757a70}.assistant-promo{background:#e9e8ef;position:relative;overflow:hidden;display:flex;align-items:center;gap:15px}.promo-orb{width:60px;height:60px;border-radius:50%;background:#d3d5e7;color:#656b99;display:grid;place-items:center;flex:0 0 auto}.promo-copy{position:relative;z-index:2}.promo-copy h3{font-family:var(--serif);font-weight:500;font-size:20px;line-height:1.12;margin:7px 0 4px}.promo-copy .text-button{font-size:9px}.promo-flower{position:absolute;right:20px;top:-29px;font-size:130px;color:#d8d8e4;opacity:.7}.page-footer{display:flex;justify-content:space-between;border-top:1px solid #e9e8e0;margin-top:25px;padding-top:12px;color:#a1a399;font-size:8px;letter-spacing:.2px}.page-footer b{color:#b6b8ae;margin:0 5px}.page-heading-row{align-items:flex-end}.page-heading-row .dark-button{margin-bottom:3px}.library-toolbar{display:flex;justify-content:space-between;align-items:center;margin:28px 0 19px;border-bottom:1px solid #e8e7df;padding-bottom:12px;gap:15px}.filter-tabs{display:flex;align-items:center;gap:4px}.filter-tabs button{border:0;background:transparent;color:#8b8f87;font-size:10px;padding:8px 10px;border-radius:6px}.filter-tabs button.selected{background:#e7e7e3;color:#434968;font-weight:700}.filter-tabs button span{margin-left:6px;color:#a5a79e;font-size:9px}.toolbar-actions{display:flex;align-items:center;gap:8px}.outline-button{min-height:33px;border:1px solid #e5e4dc;background:#fffefa;color:#6f746e;border-radius:6px;padding:0 10px;display:inline-flex;align-items:center;justify-content:center;gap:7px;font-size:9px;font-weight:600;transition:.15s}.outline-button.pressed{border-color:#bfc1d6;color:#555a88}.sort-wrap{position:relative}.sort-menu{position:absolute;right:0;top:39px;width:140px;padding:5px;background:#fffefa;border:1px solid var(--line);box-shadow:0 10px 24px #30352a18;border-radius:7px;z-index:5}.sort-menu button{border:0;background:transparent;width:100%;text-align:left;padding:8px;border-radius:5px;font-size:9px;color:#666b63}.sort-menu button:hover{background:#f2f1eb}.view-switch{display:flex;gap:2px;padding:3px;border:1px solid #e6e5de;background:#fffefa;border-radius:6px}.view-switch button{height:25px;width:27px;display:grid;place-items:center;border:0;background:transparent;border-radius:4px;color:#a1a39a}.view-switch button.active{background:#ececf2;color:#5c618d}.library-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}.library-card-cover{position:relative}.library-card-cover .document-cover{height:150px}.card-more{position:absolute;right:9px;top:9px;width:27px;height:27px;border:0;border-radius:50%;display:grid;place-items:center;background:#fffefaeb;color:#5e635e}.card-more:hover{background:#fff}.library-card-body{padding:12px 13px 10px}.library-card-body .document-title-button{font-size:11px;margin-top:9px}.library-card-body>p{font-size:9px;line-height:1.65;color:#91948c;margin:0;min-height:43px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}.tag-row{display:flex;gap:5px;margin-top:9px;flex-wrap:wrap}.tag-row span,.inspector-tags span{font-size:8px;color:#777d8f;background:#f1f1f5;padding:5px 7px;border-radius:4px}.library-card-bottom{display:flex;justify-content:space-between;align-items:center;border-top:1px solid #efeee8;margin-top:10px;padding-top:8px;color:#a0a198;font-size:8px}.library-list{display:flex;flex-direction:column;gap:7px}.library-list .library-card{display:grid;grid-template-columns:150px minmax(0,1fr);align-items:stretch}.library-list .library-card-cover .document-cover{height:100%;min-height:130px}.library-list .library-card-body>p{min-height:auto;max-width:700px}.library-list .library-card-bottom{margin-top:9px}.empty-state{padding:70px 20px;text-align:center;background:#fffefa;border:1px dashed #deded5;border-radius:10px}.empty-illustration{width:54px;height:54px;border-radius:50%;background:#eeedf4;color:#787da7;display:grid;place-items:center;margin:0 auto 15px}.empty-state h3{font-size:15px;margin:0 0 6px}.empty-state p{font-size:10px;color:#92958d;margin:0 auto 15px}.library-bottom-note{display:flex;align-items:center;gap:8px;color:#9b9e95;font-size:8px;margin-top:18px}.document-toolbar{display:flex;justify-content:space-between;align-items:center;margin-bottom:15px}.back-button{border:0;background:transparent;color:#7e837a;font-size:10px;display:flex;align-items:center;gap:7px;padding:6px 0}.back-button:hover{color:#4f5481}.document-toolbar-actions{display:flex;gap:7px}.icon-button{width:33px;height:33px;border:1px solid #e7e6df;background:#fffefa;border-radius:6px;color:#7c8179;display:grid;place-items:center}.icon-button:hover{background:#f1f0eb;color:#515782}.document-workspace{display:grid;grid-template-columns:minmax(0,1fr) 255px;gap:16px;align-items:start}.document-reading-pane,.document-inspector{background:#fffefa;border:1px solid #e8e7e0;border-radius:9px;overflow:hidden}.document-banner{min-height:190px;position:relative;overflow:hidden;display:flex;align-items:center;justify-content:space-between;padding:25px 33px;background:#e9e8ef}.banner-peach{background:#f0e6df}.banner-sage{background:#e4ebe5}.banner-blue{background:#e1e9f0}.banner-rose{background:#f0e5e7}.banner-sand{background:#eeeadf}.banner-content{max-width:65%;position:relative;z-index:2}.document-banner .eyebrow{color:#777c83}.document-banner h1{font-family:var(--serif);font-size:27px;line-height:1.18;font-weight:500;letter-spacing:-.5px;margin:11px 0 12px;color:#33383d}.document-banner p{display:flex;align-items:center;gap:8px;font-size:9px;color:#858b86;margin:0}.document-banner p i{width:3px;height:3px;border-radius:50%;background:#aeb0a6}.banner-cover-mini{position:relative;margin:8px 22px 0 0;transform:scale(1.02)}.document-article-content{max-width:760px;margin:0 auto;padding:26px 45px 37px}.article-status-row{display:flex;align-items:center;gap:10px;padding-bottom:17px;border-bottom:1px solid #eeede7;color:#a1a39a;font-size:8px}.article-section-label{display:flex;align-items:center;gap:10px;color:#9b9d93;font-size:8px;letter-spacing:1.3px;font-weight:700;margin-top:24px}.article-section-label span:first-child{color:#7d81a5}.document-article-content h2{font-size:19px;letter-spacing:-.4px;margin:9px 0 10px;font-weight:600;color:#30353a}.article-lead{font-family:var(--serif);font-size:16px;line-height:1.72;color:#61675f;margin:0}.article-divider{height:1px;background:#efeee8;margin:25px 0}.source-text{font-size:12px;line-height:1.95;color:#6e746c;max-width:690px}.source-text p{margin:0 0 15px}.article-endnote{display:flex;align-items:center;gap:10px;background:#f4f3ed;border-radius:7px;padding:12px;margin-top:25px}.endnote-mark{width:27px;height:27px;border-radius:7px;background:#e5e5ef;display:grid;place-items:center}.article-endnote div{display:flex;flex-direction:column;gap:3px;flex:1}.article-endnote b{font-size:9px}.article-endnote span:not(.endnote-mark){font-size:8px;color:#92958c}.article-endnote .text-button{font-size:8px}.document-inspector{padding:22px 18px}.inspector-block h3{font-size:13px;margin:7px 0 14px}.detail-row{display:flex;justify-content:space-between;gap:8px;align-items:center;margin:11px 0}.detail-row>span:first-child{font-size:9px;color:#999c92}.detail-row>b{font-size:9px;font-weight:600;color:#5f655e}.inspector-divider,.side-panel-divider{height:1px;background:#eeede6;margin:18px 0}.inspector-tags{display:flex;gap:5px;flex-wrap:wrap}.inspector-quote{background:#f0eff5;border-radius:7px;padding:14px;margin:17px 0}.inspector-quote>span{font-size:18px;color:#777ca3}.inspector-quote p{font-family:var(--serif);font-size:13px;line-height:1.5;color:#5a5f75;margin:6px 0 9px}.inspector-quote small{font-size:7px;letter-spacing:1px;color:#989aae}.inspector-actions{display:flex;flex-direction:column;align-items:stretch;gap:8px}.full-button{width:100%}.danger-text-button{height:29px;background:transparent;border:0;color:#a77978;display:flex;align-items:center;justify-content:center;gap:6px;font-size:9px}.danger-text-button:hover{color:#8d4d4d}.assistant-heading{align-items:center}.assistant-status{display:flex;align-items:center;gap:9px;padding:9px 13px;background:#fffefa;border:1px solid #e9e8e0;border-radius:8px}.status-orb{width:30px;height:30px;display:grid;place-items:center;border-radius:50%;background:#eeedf5;color:#7479a0}.assistant-status div{display:flex;flex-direction:column;gap:3px}.assistant-status b{font-size:9px}.assistant-status small{font-size:8px;color:#9a9d94}.assistant-layout{display:grid;grid-template-columns:minmax(0,1fr) 270px;gap:15px;margin-top:24px;align-items:stretch}.chat-panel,.assistant-side-panel{background:#fffefa;border:1px solid #e8e7e0;border-radius:9px;min-height:600px;overflow:hidden}.chat-panel{display:flex;flex-direction:column}.chat-topline{height:48px;border-bottom:1px solid #eeede7;display:flex;align-items:center;justify-content:space-between;padding:0 18px;color:#969990;font-size:8px}.chat-topline>div{display:flex;align-items:center;gap:8px}.chat-topline b{font-size:9px;color:#62685f}.chat-top-sep{color:#d0d0c7}.chat-welcome{max-width:640px;margin:auto;padding:37px 35px;text-align:center}.chat-welcome-icon{width:48px;height:48px;border-radius:15px;background:#eeedf5;color:#777ca4;display:grid;place-items:center;margin:0 auto 17px;transform:rotate(-4deg)}.chat-welcome h2{font-family:var(--serif);font-size:31px;line-height:1.17;font-weight:500;letter-spacing:-.5px;margin:10px 0;color:#34383c}.chat-welcome>p{font-size:10px;line-height:1.7;color:#8d9188;max-width:420px;margin:0 auto 25px}.suggestion-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;text-align:left}.suggestion-grid button{position:relative;min-height:106px;border:1px solid #ebeae4;background:#fcfbf7;border-radius:7px;padding:11px 10px;display:flex;flex-direction:column;align-items:flex-start;gap:6px;color:#72776e;text-align:left}.suggestion-grid button:hover{border-color:#c6c7d8;background:#f7f6fa}.suggestion-grid button>span{font-size:8px;color:#989bb1;letter-spacing:.7px}.suggestion-grid button b{font-size:9px;color:#4c514c}.suggestion-grid button small{font-size:8px;line-height:1.45;color:#999c92;max-width:120px}.suggestion-grid button svg{position:absolute;right:9px;top:10px;color:#989bb1}.chat-thread{flex:1;max-height:490px;overflow-y:auto;padding:23px 23px 12px;display:flex;flex-direction:column;gap:22px}.chat-message{display:grid;grid-template-columns:29px minmax(0,1fr);gap:11px;align-items:start}.message-avatar{width:27px;height:27px;border-radius:8px;background:#e9e9f1;display:grid;place-items:center;color:#73799e;font-size:8px;font-weight:700}.chat-message.user .message-avatar{background:#e1ebe4;color:#63846d}.message-meta{display:flex;align-items:center;gap:8px;color:#a3a59c;font-size:8px;margin:1px 0 8px}.message-meta b{font-size:9px;color:#555b56}.demo-answer-label{font-size:7px;letter-spacing:.8px;color:#9995b0;background:#f0eff6;padding:3px 5px;border-radius:4px}.message-text{font-size:11px;line-height:1.8;color:#666d65;max-width:730px}.message-text p{margin:0 0 9px}.message-sources{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-top:8px}.source-label{font-size:7px;letter-spacing:1px;color:#a0a298;font-weight:700}.source-chip{border:1px solid #e5e4df;background:#fcfbf7;border-radius:5px;display:inline-flex;align-items:center;gap:6px;height:27px;padding:0 8px;color:#69708e;font-size:8px}.source-chip:hover{border-color:#c1c3d5;background:#f5f4f9}.source-chip span{font-size:8px;font-weight:700;color:#8589a9}.thinking-indicator{height:31px;display:flex;align-items:center;gap:4px;color:#999d94;font-size:8px}.thinking-indicator i{width:5px;height:5px;border-radius:50%;background:#8b8eaf;animation:bounce 1s infinite}.thinking-indicator i:nth-child(2){animation-delay:.15s}.thinking-indicator i:nth-child(3){animation-delay:.3s;margin-right:5px}@keyframes bounce{50%{transform:translateY(-4px);opacity:.5}}.chat-composer-wrap{padding:13px 17px 12px;border-top:1px solid #efeee8;background:#fffefa}.chat-composer{border:1px solid #dedfdc;border-radius:8px;padding:9px 10px 8px;background:#fff;box-shadow:0 3px 12px #30352807}.chat-composer:focus-within{border-color:#b9bbd2;box-shadow:0 0 0 3px #a6acd51d}.chat-composer textarea{width:100%;min-height:40px;max-height:110px;resize:vertical;border:0;outline:0;background:transparent;font-size:10px;color:#4e544d}.chat-composer textarea::placeholder{color:#a7aaa1}.composer-bottom{display:flex;align-items:center;justify-content:space-between}.composer-scope{display:flex;align-items:center;gap:6px;color:#9b9e95;font-size:8px}.composer-scope select{border:0;background:transparent;max-width:210px;color:#70766d;font-size:8px;outline:0}.scope-divider{height:12px;width:1px;background:#e8e7e0}.send-button{width:29px;height:29px;border:0;border-radius:6px;background:#555b84;color:#fff;display:grid;place-items:center}.send-button:hover:not(:disabled){background:#3f456d}.composer-disclaimer{text-align:center;font-size:7px;color:#b0b1a8;margin:7px 0 0}.assistant-side-panel{padding:18px 15px;display:flex;flex-direction:column}.side-panel-block h3{font-size:13px;margin:7px 0 6px}.side-panel-block>p{font-size:8px;line-height:1.65;color:#999c92;margin:0 0 12px}.source-select-row{width:100%;display:flex;align-items:center;gap:8px;background:transparent;border:0;border-radius:6px;text-align:left;padding:8px 6px;color:#9b9e95}.source-select-row:hover,.source-select-row.chosen{background:#f3f2f7}.source-select-row.chosen{color:#75799e}.source-select-icon{width:27px;height:27px;border-radius:6px;display:grid;place-items:center;flex:0 0 auto;background:#f0eff5;color:#7479a2}.source-select-icon.all-icon{background:#e7e8ef;color:#696f94}.source-select-row>span:nth-child(2){display:flex;flex-direction:column;gap:3px;min-width:0;flex:1}.source-select-row b{font-size:8px;font-weight:600;color:#62685f;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.source-select-row small{font-size:7px;color:#a0a39a}.source-select-row>svg{color:#8186a8}.assistant-tip{margin-top:2px;padding:13px;background:#f1f0f5;border-radius:7px}.tip-icon{width:25px;height:25px;background:#e1e1ef;border-radius:6px;color:#767ba4;display:grid;place-items:center;margin-bottom:12px}.assistant-tip h3{font-family:var(--serif);font-size:17px;font-weight:500;line-height:1.2;margin:7px 0}.assistant-tip p{font-size:8px;line-height:1.7;color:#8e91a0;margin:0}.source-integrity{display:flex;gap:7px;color:#a0a299;font-size:7px;line-height:1.6;margin-top:auto;padding-top:14px}.source-integrity svg{flex:0 0 auto}.settings-layout{display:grid;grid-template-columns:185px minmax(0,1fr);gap:25px;margin-top:29px;align-items:start}.settings-nav{display:flex;flex-direction:column;gap:4px}.settings-nav button{height:37px;border:0;background:transparent;text-align:left;padding:0 10px;border-radius:6px;display:flex;align-items:center;gap:8px;color:#858a81;font-size:10px}.settings-nav button.active{background:#e8e8e5;color:#555b83;font-weight:700}.settings-content{background:#fffefa;border:1px solid #e9e8e0;border-radius:9px;padding:25px 28px}.settings-section h2{font-size:16px;margin:8px 0 5px}.settings-description{font-size:9px;color:#969990;margin:0 0 18px}.profile-edit-row{display:flex;align-items:center;gap:11px;padding:14px 0;border-top:1px solid #efeee8;border-bottom:1px solid #efeee8;margin-bottom:14px}.large-avatar{width:39px;height:39px;font-size:11px}.profile-edit-row>div:nth-child(2){display:flex;flex-direction:column;gap:3px;flex:1}.profile-edit-row b{font-size:10px}.profile-edit-row span{font-size:8px;color:#999c93}.settings-field{display:grid;grid-template-columns:130px minmax(0,1fr);align-items:center;margin:10px 0}.settings-field label{font-size:9px;color:#858a81}.settings-field input{height:34px;border:1px solid #e8e7e0;border-radius:6px;padding:0 10px;background:#faf9f5;color:#8e928a;font-size:9px}.settings-divider{height:1px;background:#eeede7;margin:25px 0}.preference-row{display:flex;justify-content:space-between;align-items:center;gap:15px;padding:13px 0;border-top:1px solid #f0efe9}.preference-row>div{display:flex;flex-direction:column;gap:4px}.preference-row b{font-size:10px}.preference-row span{font-size:8px;color:#999c93}.toggle{width:34px;height:19px;border:0;border-radius:20px;background:#d9d9d2;padding:2px;flex:0 0 auto;transition:background .2s}.toggle span{width:15px;height:15px;display:block;border-radius:50%;background:white;box-shadow:0 1px 3px #3332;transition:transform .2s}.toggle.on{background:#70769e}.toggle.on span{transform:translateX(15px)}.signout-section{display:flex;align-items:center;justify-content:space-between}.signout-section .settings-description{margin-bottom:0}.modal-backdrop{position:fixed;inset:0;background:#25282d60;backdrop-filter:blur(4px);z-index:100;display:grid;place-items:center;padding:20px;animation:fadeIn .16s ease}@keyframes fadeIn{from{opacity:0}to{opacity:1}}.modal{position:relative;width:min(100%,440px);background:#fffefa;border:1px solid #eeede7;border-radius:12px;padding:25px;box-shadow:0 24px 80px #171a2040;animation:modalIn .2s ease}.modal-wide{width:min(100%,535px)}@keyframes modalIn{from{transform:translateY(8px) scale(.99);opacity:.7}to{transform:none;opacity:1}}.modal-close{position:absolute;right:13px;top:13px;border:0;background:transparent;width:28px;height:28px}.modal-heading{text-align:center;padding:4px 12px 0}.modal-icon{width:43px;height:43px;border-radius:12px;background:#ebebf3;color:#7378a0;display:grid;place-items:center;margin:0 auto 13px}.modal-heading h2{font-family:var(--serif);font-weight:500;font-size:25px;letter-spacing:-.5px;margin:7px 0}.modal-heading>p{font-size:9px;line-height:1.7;color:#93968d;margin:0 auto;max-width:350px}.upload-dropzone{border:1px dashed #c9c9ce;border-radius:9px;background:#faf9f6;text-align:center;padding:22px;margin-top:22px}.upload-illustration{height:73px;position:relative;width:94px;margin:0 auto 4px}.upload-page{position:absolute;width:47px;height:58px;border-radius:6px;display:grid;place-items:center}.page-back{left:14px;top:7px;background:#e0e5df;color:#78917c;transform:rotate(-10deg)}.page-front{left:34px;top:4px;background:#e4e3f0;color:#6e739b;transform:rotate(8deg);box-shadow:0 6px 12px #41476614}.upload-spark{position:absolute;right:0;top:-1px;color:#b3a7a0;font-size:18px}.upload-dropzone h3{font-size:13px;margin:5px 0}.upload-dropzone p{font-size:9px;color:#999c93;margin:0 0 13px}.upload-dropzone .dark-button{height:33px}.upload-supported{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:15px 2px 10px}.upload-supported>div{display:flex;align-items:center;gap:8px;color:#7b809e}.upload-supported>div span{display:flex;flex-direction:column;gap:3px}.upload-supported b{font-size:9px;color:#666c64}.upload-supported small{font-size:7px;color:#9da097}.upload-limit{grid-column:1/-1;text-align:center;font-size:7px;letter-spacing:1px;color:#a4a69d;margin-top:3px}.modal-footnote{display:flex;align-items:center;gap:6px;color:#a4a69d;font-size:7px;line-height:1.5;margin:8px 0 0}.visually-hidden{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}.compact-modal-heading{text-align:left;padding:5px 0 15px}.compact-modal-heading h2{font-size:21px}.compact-modal-heading>p{margin:0;max-width:none}.action-list{display:flex;flex-direction:column;gap:4px}.action-list button{display:flex;align-items:center;gap:11px;border:0;border-radius:7px;background:transparent;padding:10px;color:#80857d;text-align:left}.action-list button:hover{background:#f3f2ed}.action-list button>span{display:flex;flex-direction:column;gap:3px;flex:1}.action-list b{font-size:10px;color:#545a53}.action-list small{font-size:8px;color:#9a9d94}.action-list button>svg:last-child{color:#a2a49b}.action-list .action-danger{color:#ac7777}.action-list .action-danger b{color:#a16e6e}.delete-modal-icon{width:43px;height:43px;display:grid;place-items:center;border-radius:12px;background:#f6eaea;color:#af7777;margin-bottom:12px}.delete-modal-icon+.modal-heading h2{font-size:23px}.modal-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:18px}.danger-button{height:34px;border:0;border-radius:6px;background:#a66d6d;color:white;padding:0 12px;font-size:9px;font-weight:600}.danger-button:hover{background:#8e5757}.source-modal-head{display:flex;align-items:center;gap:10px;margin:5px 0 17px}.source-modal-icon{width:37px;height:37px;border-radius:9px;background:#e9e9f2;color:#74799f;display:grid;place-items:center}.source-modal-head h2{font-size:15px;margin:4px 0 0}.source-meta-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}.source-meta-grid div{background:#f4f3ee;border-radius:6px;padding:9px}.source-meta-grid span,.source-meta-grid b{display:block}.source-meta-grid span{font-size:7px;color:#999c92;margin-bottom:4px}.source-meta-grid b{font-size:10px;color:#555b68}.source-excerpt{border:1px solid #ecebe5;border-radius:7px;padding:13px;margin:13px 0 15px}.source-excerpt p{font-size:10px;line-height:1.75;color:#6f756d;margin:8px 0 0}.toast-message{position:fixed;right:22px;bottom:22px;z-index:120;display:flex;align-items:center;gap:9px;min-height:43px;padding:0 12px;background:#303640;color:#f8f7f2;box-shadow:0 10px 30px #20252d30;border-radius:8px;font-size:10px;max-width:min(440px,calc(100vw - 30px));animation:toastIn .2s ease}.toast-message>span{color:#a6c8ae}.toast-message button{border:0;background:transparent;color:#bdc0c3;padding:4px;margin-left:5px;display:grid;place-items:center}@keyframes toastIn{from{transform:translateY(8px);opacity:0}to{transform:none;opacity:1}}.auth-screen{min-height:100vh;display:grid;grid-template-columns:1.03fr .97fr;background:#f8f7f2}.auth-art{position:relative;background:#e6e7e1;overflow:hidden;min-height:100vh;padding:45px 55px}.auth-art:before{content:'';position:absolute;width:580px;height:580px;border:1px solid #bfc4b9;border-radius:50%;left:-130px;top:15%;opacity:.45}.auth-art:after{content:'';position:absolute;width:460px;height:460px;border:1px solid #c7c9c1;border-radius:50%;left:-70px;top:21%;opacity:.5}.auth-art-copy{position:relative;z-index:3;display:flex;align-items:center;gap:10px}.auth-art-copy p{position:absolute;left:0;top:68px;font-family:var(--serif);font-size:22px;color:#5f665f;max-width:245px;line-height:1.4}.auth-art-orbit{position:absolute;border-radius:50%;background:#dbdce9}.orbit-one{width:250px;height:250px;right:9%;top:16%;opacity:.7}.orbit-two{width:115px;height:115px;right:23%;bottom:18%;background:#d4e3d8}.auth-paper-stack{position:absolute;right:17%;top:31%;width:320px;height:340px;z-index:2}.auth-paper{position:absolute;width:235px;height:300px;border-radius:6px;padding:20px;box-shadow:0 16px 35px #31372d27;display:flex;flex-direction:column;justify-content:space-between}.auth-paper span,.auth-paper i{font-size:8px;letter-spacing:1px;color:#ffffffb5;font-style:normal}.auth-paper b{font-family:var(--serif);font-weight:500;font-size:27px;line-height:1.2;color:#fff}.paper-a{background:linear-gradient(145deg,#7983a5,#4f5d74);transform:rotate(-9deg);left:12px;top:14px}.paper-b{background:linear-gradient(145deg,#bd9279,#876c63);transform:rotate(8deg);left:99px;top:12px}.paper-c{background:linear-gradient(145deg,#849a89,#526d66);transform:rotate(2deg);left:63px;top:31px}.auth-art-footer{position:absolute;bottom:36px;left:55px;right:55px;border-top:1px solid #cfd1c9;padding-top:11px;color:#82887f;font-size:9px;display:flex;justify-content:space-between}.auth-art-footer span{font-size:8px;letter-spacing:1px}.auth-panel{padding:30px 9%;display:flex;flex-direction:column}.auth-panel-top{display:flex;justify-content:flex-end;align-items:center;gap:10px;color:#999c93;font-size:9px}.auth-panel-top .text-button{font-size:9px}.auth-form{width:min(100%,360px);margin:auto}.auth-form h1{font-family:var(--serif);font-size:35px;font-weight:500;letter-spacing:-.8px;margin:10px 0 7px}.auth-form>p{font-size:10px;margin:0 0 29px}.field-label{display:flex;flex-direction:column;gap:7px;font-size:9px;color:#6e746d;font-weight:600;margin:15px 0}.field-label input{height:42px;border:1px solid #e3e2da;border-radius:7px;padding:0 12px;background:#fffefa;font-size:10px;color:#424740}.field-label input:focus{border-color:#aeb1cb}.auth-submit{width:100%;height:42px;margin-top:8px}.auth-submit svg{margin-left:auto}.demo-link{display:flex;align-items:center;justify-content:center;gap:6px;width:100%;border:0;background:transparent;color:#74799d;font-size:9px;margin-top:14px}.auth-note{text-align:center;color:#a7aaa1;font-size:8px;margin-top:35px}.form-error{color:#a66d6d!important;background:#f7eded;border-radius:5px;padding:8px;margin:0!important;font-size:8px!important}.mobile-scrim{display:none}.compact-mode .library-grid{gap:10px}.compact-mode .library-card-body{padding:9px}
@media(max-width:1150px){.sidebar{width:210px}.main-area{margin-left:210px}.page-content{padding-left:29px;padding-right:29px}.topbar{padding:0 29px}.document-workspace{grid-template-columns:minmax(0,1fr) 225px}.assistant-layout{grid-template-columns:minmax(0,1fr) 235px}.library-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.hero-copy{padding-left:28px}.hero-copy h2{font-size:32px}.note-one{right:48%}}
@media(max-width:850px){.sidebar{transform:translateX(-100%);transition:transform .25s;box-shadow:12px 0 35px #24293215}.sidebar.sidebar-open{transform:translateX(0)}.main-area{margin-left:0}.mobile-menu-button{display:grid;place-items:center;width:30px;height:30px;border:0;background:transparent;color:#777c75;margin-right:8px}.topbar{height:60px;padding:0 20px}.mobile-scrim{display:block;position:fixed;inset:0;background:#20242b55;border:0;z-index:35}.page-content{padding:27px 20px 20px}.document-workspace,.assistant-layout{grid-template-columns:1fr}.document-inspector{display:grid;grid-template-columns:1fr 1fr;gap:12px}.inspector-divider{display:none}.inspector-quote{margin:0}.inspector-actions{grid-column:1/-1}.assistant-side-panel{min-height:auto}.source-integrity{margin-top:12px}.assistant-layout .chat-panel{min-height:570px}.assistant-side-panel{display:grid;grid-template-columns:1fr 1fr;gap:14px}.side-panel-divider{display:none}.assistant-tip{margin:0}.source-integrity{grid-column:1/-1}.auth-art{padding:35px}.auth-paper-stack{right:2%;transform:scale(.82);transform-origin:top right}.auth-art-footer{left:35px;right:35px}}
@media(max-width:620px){.topbar{padding:0 13px}.breadcrumbs span,.breadcrumbs svg{display:none}.topbar-actions{gap:7px}.global-search{width:35px;height:33px;padding:0 9px;border:0;background:transparent}.global-search input,.global-search kbd{display:none}.global-search:focus-within{position:absolute;left:50px;right:88px;width:auto;background:#fffefa;border:1px solid #e8e7df;z-index:3}.global-search:focus-within input{display:block}.topbar-upload{width:34px;padding:0;justify-content:center}.topbar-upload span{display:none}.page-content{padding:23px 14px 16px}.greeting-row h1,.page-heading-row h1,.assistant-heading h1{font-size:28px}.greeting-mark{display:none}.dashboard-hero{grid-template-columns:1fr;min-height:auto}.hero-copy{padding:24px 22px 20px}.hero-copy h2{font-size:32px}.hero-copy p{max-width:100%}.hero-visual{height:190px;min-height:190px}.hero-image{width:57%;height:85%;right:21%;top:7%}.note-one{left:7%;right:auto;top:17%}.note-two{right:3%;bottom:12%}.section-heading h2{font-size:15px}.dashboard-section-heading{margin-top:24px}.recent-doc-grid{grid-template-columns:1fr;gap:10px}.recent-doc-card{display:grid;grid-template-columns:126px minmax(0,1fr)}.recent-doc-card .document-cover{height:100%;min-height:148px}.recent-doc-info{padding:10px}.recent-doc-top{align-items:flex-start}.recent-doc-info .document-title-button{font-size:10px;margin:7px 0}.recent-doc-info .doc-meta-line{flex-wrap:wrap}.doc-card-footer{margin-top:8px;padding-top:6px}.bottom-dashboard-row{grid-template-columns:1fr;gap:10px}.library-progress-panel,.assistant-promo{padding:15px}.page-footer{font-size:7px}.page-heading-row{align-items:flex-start}.page-heading-row .dark-button{padding:0 10px;font-size:8px;height:34px}.library-toolbar{align-items:flex-start;flex-direction:column;margin-top:21px}.filter-tabs{width:100%;overflow-x:auto}.filter-tabs button{flex:0 0 auto}.toolbar-actions{align-self:flex-end}.library-grid{grid-template-columns:1fr 1fr;gap:9px}.library-card-cover .document-cover{height:115px;padding:10px}.cover-title{font-size:13px;margin-top:13px}.cover-foot{left:10px;right:10px;bottom:8px;font-size:6px}.cover-stamp{right:8px;top:8px}.library-card-body{padding:9px}.library-card-body .document-title-button{font-size:9px}.library-card-body>p{font-size:8px;min-height:48px}.library-card-meta{align-items:flex-start;flex-direction:column;gap:5px}.library-card-bottom{font-size:7px}.library-list .library-card{grid-template-columns:100px minmax(0,1fr)}.library-list .library-card-cover .document-cover{min-height:130px}.library-list .library-card-body>p{display:none}.document-toolbar{margin-bottom:10px}.document-banner{min-height:155px;padding:18px}.document-banner h1{font-size:21px}.banner-content{max-width:100%}.banner-cover-mini{display:none}.document-article-content{padding:19px 18px 25px}.document-article-content h2{font-size:17px}.article-lead{font-size:14px}.source-text{font-size:10px}.document-inspector{grid-template-columns:1fr}.inspector-quote{margin:0}.document-toolbar-actions .outline-button{font-size:8px;padding:0 7px}.assistant-heading{align-items:flex-start;flex-direction:column}.assistant-status{align-self:flex-start}.assistant-layout{margin-top:17px}.chat-panel{min-height:570px}.chat-welcome{padding:30px 15px}.chat-welcome h2{font-size:27px}.suggestion-grid{grid-template-columns:1fr}.suggestion-grid button{min-height:65px;padding:9px 34px 9px 10px}.suggestion-grid button small{max-width:none}.suggestion-grid button svg{top:50%;transform:translateY(-50%)}.chat-thread{padding:18px 12px;max-height:450px}.chat-composer-wrap{padding:10px}.composer-scope{max-width:calc(100% - 40px)}.composer-scope select{max-width:115px}.composer-scope>span:last-child{display:none}.assistant-side-panel{grid-template-columns:1fr}.assistant-tip{padding:13px}.settings-layout{grid-template-columns:1fr;gap:12px}.settings-nav{flex-direction:row;overflow-x:auto}.settings-nav button{flex:0 0 auto}.settings-content{padding:18px 15px}.settings-field{grid-template-columns:90px minmax(0,1fr)}.signout-section{align-items:flex-start;flex-direction:column}.auth-screen{grid-template-columns:1fr}.auth-art{min-height:270px;padding:23px}.auth-art-copy p{font-size:16px;top:50px;max-width:180px}.auth-paper-stack{right:0;top:90px;transform:scale(.46);transform-origin:top right}.auth-art-footer{bottom:14px;left:23px;right:23px}.auth-panel{min-height:calc(100vh - 270px);padding:18px 25px}.auth-form{margin:35px auto}.auth-form h1{font-size:29px}.auth-panel-top{font-size:8px}.modal{padding:20px 16px}.upload-supported{grid-template-columns:1fr}.upload-limit{grid-column:1}.toast-message{right:10px;bottom:10px;font-size:9px}}
`;

export default App;
