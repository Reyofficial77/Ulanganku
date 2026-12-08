import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import DeferredChatbot from "../components/DeferredChatbot";
import { Brand, GoogleMark, Icon } from "../components/Icon";
import { useAuth } from "../lib/auth";
import { copyText, useTitle } from "../lib/hooks";
import { resolveTheme, usePreferences } from "../lib/preferences";
import { Link } from "../lib/router";

type McpMode = "prompt" | "config";
type PromptTargetId = "chatgpt" | "claude" | "ide" | "cli";
type ConfigTargetId = "web-mobile" | "antigravity" | "claude-desktop" | "cursor" | "cli";

export default function Landing() {
  const { prefs, setTheme, t } = usePreferences();
  const activeTheme = resolveTheme(prefs.theme);
  const { user } = useAuth();
  const baseId = useId();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mcpMode, setMcpMode] = useState<McpMode>("prompt");
  const [promptTarget, setPromptTarget] = useState<PromptTargetId>("chatgpt");
  const [configTarget, setConfigTarget] = useState<ConfigTargetId>("web-mobile");
  const [copyState, setCopyState] = useState<{ key: string; status: "ok" | "err" } | null>(null);

  const mobileToggleRef = useRef<HTMLButtonElement>(null);
  const copyTimerRef = useRef<number | null>(null);

  const host = window.location.host;
  const isLocalHost = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
  const mcpUrl = isLocalHost ? "https://www.myulangan.my.id/api/mcp" : `${window.location.origin}/api/mcp`;

  useTitle(
    t("Ulanganku - Ulangan online untuk sekolah", "Ulanganku - Online exams for schools"),
    false,
    t(
      "Buat ulangan digital untuk guru dan sekolah, bagikan lewat satu tautan, dan pantau hasilnya secara realtime. Murid cukup membuka tautan tanpa membuat akun.",
      "Create digital exams for teachers and schools, share via one link, and monitor results in real time. Students just open the link with no account required.",
    ),
  );

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
        mobileToggleRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileMenuOpen]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  async function handleCopy(key: string, value: string) {
    const ok = await copyText(value);
    setCopyState({ key, status: ok ? "ok" : "err" });
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopyState(null), 2600);
  }

  function handleTabListKeyDown<T extends string>(
    event: KeyboardEvent<HTMLDivElement>,
    ids: readonly T[],
    current: T,
    onSelect: (next: T) => void,
  ) {
    const index = ids.indexOf(current);
    if (index < 0) return;
    let nextIndex = -1;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % ids.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + ids.length) % ids.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = ids.length - 1;
    if (nextIndex < 0) return;

    event.preventDefault();
    const nextId = ids[nextIndex];
    onSelect(nextId);
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    const targetButton = buttons[nextIndex];
    if (targetButton) {
      targetButton.focus();
      targetButton.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  const questionFormats = [
    t("Pilihan ganda", "Multiple choice"),
    t("Pilihan ganda kompleks", "Multiple select"),
    t("Benar / Salah", "True / False"),
    t("Isian singkat", "Short answer"),
    t("Isian rumpang", "Fill in the blank"),
    t("Menjodohkan", "Matching"),
    t("Mengurutkan", "Ordering"),
    t("Numerik", "Numeric"),
    t("Uraian", "Essay"),
    t("Soal cerita & tabel", "Reading passages & tables"),
  ];

  const supportingFeatures = [
    {
      icon: "link" as const,
      title: t("Satu tautan per ulangan", "One link per exam"),
      text: t("Setiap ulangan punya URL khusus yang langsung bisa dibagikan ke grup kelas.", "Each exam gets a dedicated URL ready to share with your class."),
    },
    {
      icon: "users" as const,
      title: t("Murid tanpa akun", "No student accounts needed"),
      text: t("Murid cukup membuka tautan, menulis nama, lalu langsung mengerjakan soal.", "Students simply open the link, enter their name, and start the exam."),
    },
    {
      icon: "eye" as const,
      title: t("Pantau pengerjaan langsung", "Live progress monitoring"),
      text: t("Lihat murid yang sedang mengerjakan, percobaan ulang, hingga yang sudah selesai.", "See who is actively working, retaking attempts, or already submitted."),
    },
    {
      icon: "code" as const,
      title: t("Terhubung ke AI Agent via MCP", "Connect AI Agents via MCP"),
      text: t("Susun soal, seimbangkan kunci jawaban, atur batas ulangan, dan terbitkan dari ChatGPT, Claude, atau IDE.", "Draft questions, balance answer keys, adjust retake rules, and publish from ChatGPT, Claude, or IDEs."),
    },
    {
      icon: "chart" as const,
      title: t("Analisis hasil & ekspor CSV", "Result insights & CSV export"),
      text: t("Cek distribusi nilai, butir soal tersulit, lalu unduh rekap nilai ke file CSV.", "Review score distribution, hardest questions, and export grades to CSV."),
    },
  ];

  const workflowSteps = [
    {
      num: "01",
      title: t("Masuk dengan akun Google", "Sign in with Google"),
      text: t("Tidak perlu formulir pendaftaran. Gunakan akun Google guru untuk membuka dashboard atau menghubungkan MCP.", "No long registration forms. Use your Google teacher account for the dashboard or MCP connection."),
    },
    {
      num: "02",
      title: t("Susun manual, template, atau AI Agent", "Build manually, via template, or AI Agent"),
      text: t("Tulis soal di editor, pilih 24 template siap pakai, atau suruh AI Agent Anda membuat draf lewat MCP.", "Write questions in the editor, pick from 24 ready templates, or let your AI Agent draft via MCP."),
    },
    {
      num: "03",
      title: t("Bagikan tautan dan pantau nilai", "Share the link and monitor scores"),
      text: t("Publish sekali untuk mendapatkan URL ujian. Jawaban objektif dinilai otomatis, soal terbuka dinilai AI dan bisa dikoreksi guru.", "Publish once to lock the exam URL. Objective items auto-grade while open-ended answers are AI-graded and teacher-reviewable."),
    },
  ];

  const promptTargets: {
    id: PromptTargetId;
    label: string;
    heading: string;
    summary: string;
    steps: string[];
    codeLabel: string;
    promptText: string;
    note: string;
  }[] = [
    {
      id: "chatgpt",
      label: "ChatGPT",
      heading: t("Pasang di ChatGPT Web, Desktop, & Aplikasi HP", "Set up in ChatGPT Web, Desktop, & Mobile App"),
      summary: t(
        "Tambahkan connector MCP sekali di ChatGPT Web atau Desktop (Developer Mode / Apps & Connectors), lalu koneksinya ikut aktif di aplikasi iOS & Android.",
        "Add the MCP connector once in ChatGPT Web or Desktop (Apps & Connectors), and the connection automatically syncs to the iOS & Android mobile app.",
      ),
      steps: [
        t(`Buka Settings -> Apps & Connectors -> Add MCP Server, masukkan URL ${mcpUrl} dengan autentikasi OAuth lalu klik Connect.`, `Open Settings -> Apps & Connectors -> Add MCP Server, enter ${mcpUrl} with OAuth authentication, and click Connect.`),
        t("Masuk dengan akun Google Ulanganku pada jendela OAuth yang muncul.", "Sign in with your Ulanganku Google account when the OAuth window opens."),
        t("Salin dan kirim prompt di bawah ini di chat ChatGPT (Web, Desktop, atau Mobile App).", "Copy and send the prompt below in any ChatGPT chat (Web, Desktop, or Mobile App)."),
      ],
      codeLabel: t("Prompt siap pakai · ChatGPT", "Ready-to-use prompt · ChatGPT"),
      promptText: t(
        `Gunakan MCP Ulanganku (${mcpUrl}) untuk membuat ulangan Matematika Kelas VIII tentang Teorema Pythagoras.\nBuat 20 soal pilihan ganda dengan kunci jawaban merata (A, B, C, D), atur durasi 45 menit, aktifkan acak soal dan boleh mengulang maksimal 2 kali, lalu berikan link editor dan link publiknya.`,
        `Use the Ulanganku MCP (${mcpUrl}) to create a Grade 8 Math exam on the Pythagorean Theorem.\nCreate 20 multiple-choice questions with evenly distributed answer keys (A, B, C, D), set 45 minutes duration, enable question shuffling and allow retakes up to 2 attempts, then share the editor and public links.`,
      ),
      note: t("Setelah connector terpasang sekali di akun ChatGPT Anda, cukup kirim prompt seperti di atas langsung dari HP maupun laptop.", "Once the connector is added to your ChatGPT account, you can send prompts like this from mobile or desktop."),
    },
    {
      id: "claude",
      label: "Claude",
      heading: t("Pasang di Claude Web, Desktop, & Aplikasi HP", "Set up in Claude Web, Desktop, & Mobile App"),
      summary: t(
        "Claude mendukung Custom Connector Remote MCP dengan OAuth 2.1 + PKCE sehingga bekerja di claude.ai, Claude Desktop, dan Claude Mobile App.",
        "Claude supports Remote MCP Custom Connectors with OAuth 2.1 + PKCE across claude.ai, Claude Desktop, and the Claude Mobile App.",
      ),
      steps: [
        t(`Buka Settings -> Connectors -> Add custom connector, masukkan URL ${mcpUrl} lalu klik Connect.`, `Open Settings -> Connectors -> Add custom connector, paste ${mcpUrl}, and click Connect.`),
        t("Setujui login Google Ulanganku pada halaman OAuth.", "Approve Google sign-in for Ulanganku on the OAuth prompt."),
        t("Salin prompt di bawah ini untuk langsung membuat soal dan mengatur setelan lanjutannya di Claude.", "Copy the prompt below to immediately draft questions and adjust advanced settings in Claude."),
      ],
      codeLabel: t("Prompt siap pakai · Claude", "Ready-to-use prompt · Claude"),
      promptText: t(
        `Sambungkan ke Ulanganku MCP dan cek akun saya dengan whoami.\nLalu buatkan draf ulangan Bahasa Indonesia Kelas VII berisi 10 soal cerita pilihan ganda dan 2 soal uraian, aktifkan tampilkan nilai, atur boleh mengulang tanpa batas (maxAttempts: 0), dan jika akun saya PRO pasang banner yang tersedia.`,
        `Connect to Ulanganku MCP and check my account with whoami.\nThen draft a Grade 7 Indonesian Language exam with 10 story-based multiple-choice questions and 2 essays, enable showScore, allow unlimited retakes (maxAttempts: 0), and attach an available banner if my account is PRO.`,
      ),
      note: t("Jika belum sempat memasang connector, Claude Desktop versi gratis juga bisa memakai tab Opsi 2 (claude_desktop_config.json).", "If you use local Claude Desktop without Connectors, switch to Option 2 (claude_desktop_config.json)."),
    },
    {
      id: "ide",
      label: "Antigravity / Cursor",
      heading: t("Pasang lewat Prompt di Antigravity atau Cursor", "Set up via Prompt in Antigravity or Cursor"),
      summary: t(
        "Agent coding di Antigravity dan Cursor bisa mengedit file konfigurasi MCP Anda secara otomatis jika diberi instruksi yang tepat.",
        "Coding agents in Antigravity and Cursor can update your MCP configuration file automatically when given the exact URL and config target.",
      ),
      steps: [
        t("Buka chat agent di Antigravity atau Cursor.", "Open the agent chat in Antigravity or Cursor."),
        t("Salin dan jalankan prompt di bawah ini agar agent mendaftarkan server MCP Ulanganku.", "Copy and send the prompt below so the agent registers the Ulanganku MCP server."),
        t("Saat agent memanggil tool pertama kali, selesaikan login Google di browser yang terbuka.", "When the agent calls a tool for the first time, complete the Google sign-in in your browser."),
      ],
      codeLabel: t("Prompt setup otomatis · Antigravity / Cursor", "Auto-setup prompt · Antigravity / Cursor"),
      promptText: t(
        `Tambahkan Remote MCP server "ulanganku" dengan URL ${mcpUrl} ke file konfigurasi MCP saya (mcp_config.json untuk Antigravity atau .cursor/mcp.json untuk Cursor).\nSetelah terhubung, panggil whoami untuk memastikan akun Google Ulanganku saya aktif dan cek apakah akun saya berstatus PRO.`,
        `Add the remote MCP server "ulanganku" with URL ${mcpUrl} to my MCP config file (mcp_config.json for Antigravity or .cursor/mcp.json for Cursor).\nOnce connected, call whoami to verify my Ulanganku Google account and check whether PRO status is active.`,
      ),
      note: t("Anda juga bisa langsung menyalin isi JSON-nya secara manual melalui tab Opsi 2.", "You can also copy the JSON snippet directly from Option 2."),
    },
    {
      id: "cli",
      label: "Claude Code / Gemini CLI",
      heading: t("Pasang lewat Prompt / Perintah di CLI Agent", "Set up via Prompt / Command in CLI Agents"),
      summary: t(
        "Untuk pengguna Claude Code atau Gemini CLI di terminal, minta agent menambahkan transport HTTP Ulanganku atau jalankan satu perintah singkat.",
        "For Claude Code or Gemini CLI in the terminal, ask the agent to register the HTTP MCP endpoint or run the one-line command.",
      ),
      steps: [
        t("Buka terminal dengan Claude Code atau Gemini CLI.", "Open your terminal with Claude Code or Gemini CLI."),
        t("Kirim prompt di bawah ini ke agent CLI Anda, atau pilih Opsi 2 untuk menyalin konfigurasi JSON.", "Send the prompt below to your CLI agent, or switch to Option 2 for the JSON config."),
        t("Ikuti tautan OAuth Google yang muncul di terminal untuk menyambungkan akun.", "Follow the Google OAuth URL in the terminal to authorize your account."),
      ],
      codeLabel: t("Prompt · Claude Code / Gemini CLI", "Prompt · Claude Code / Gemini CLI"),
      promptText: t(
        `Daftarkan MCP server HTTP bernama "ulanganku" ke endpoint ${mcpUrl} (contoh di Claude Code: \`claude mcp add --transport http ulanganku ${mcpUrl}\`, atau di Gemini CLI: tambahkan ke ~/.gemini/settings.json).\nSetelah aktif, buatkan 15 soal IPA tentang Tata Surya dengan variasi jawaban A/B/C/D yang seimbang.`,
        `Register an HTTP MCP server named "ulanganku" pointing to ${mcpUrl} (e.g. in Claude Code: \`claude mcp add --transport http ulanganku ${mcpUrl}\`, or in Gemini CLI: add it to ~/.gemini/settings.json).\nOnce connected, create 15 Science questions on the Solar System with balanced A/B/C/D keys.`,
      ),
      note: t("Token Bearer tersimpan aman di sisi client MCP dan hanya mengakses ulangan milik akun Google yang Anda setujui.", "Bearer tokens are scoped strictly to the Google account you authorize."),
    },
  ];

  const configTargets: {
    id: ConfigTargetId;
    label: string;
    heading: string;
    summary: string;
    filePath: string;
    steps: string[];
    codeLabel: string;
    codeContent: string;
    isJson: boolean;
    note: string;
  }[] = [
    {
      id: "web-mobile",
      label: "Web & Mobile App",
      heading: t("ChatGPT & Claude (Web, Desktop, iOS/Android)", "ChatGPT & Claude (Web, Desktop, iOS/Android)"),
      summary: t(
        "Aplikasi Web dan Mobile memakai form Connector bawaan (bukan file JSON lokal). Isi tiga kolom di bawah pada menu Connectors.",
        "Web and Mobile apps use their built-in Connector form rather than a local JSON file. Enter these values in your Connectors settings.",
      ),
      filePath: t("Settings -> Connectors / Apps & Connectors", "Settings -> Connectors / Apps & Connectors"),
      steps: [
        t("ChatGPT (Web/Desktop/HP): Settings -> Apps & Connectors -> Add MCP Server.", "ChatGPT (Web/Desktop/Mobile): Settings -> Apps & Connectors -> Add MCP Server."),
        t("Claude (Web/Desktop/HP): Settings -> Connectors -> Add custom connector.", "Claude (Web/Desktop/Mobile): Settings -> Connectors -> Add custom connector."),
        t("Isi Server URL berikut, pilih OAuth, lalu klik Connect dan login dengan Google.", "Paste the Server URL below, choose OAuth, click Connect, and sign in with Google."),
      ],
      codeLabel: t("Konfigurasi Connector Remote MCP", "Remote MCP Connector settings"),
      codeContent: `Name: Ulanganku\nServer URL: ${mcpUrl}\nTransport: Streamable HTTP\nAuthentication: OAuth 2.1 (PKCE + Dynamic Client Registration)`,
      isJson: false,
      note: t("Setelah terhubung di web atau desktop, connector otomatis tersedia di aplikasi ChatGPT/Claude di Android maupun iOS.", "Once connected on web or desktop, the connector automatically syncs to the ChatGPT/Claude Android and iOS apps."),
    },
    {
      id: "antigravity",
      label: "Antigravity",
      heading: t("Isi mcp_config.json di Antigravity", "Add to mcp_config.json in Antigravity"),
      summary: t(
        "Tempel blok JSON berikut ke file konfigurasi MCP Antigravity untuk koneksi langsung via Streamable HTTP + OAuth.",
        "Paste this JSON block into your Antigravity MCP config file to connect directly via Streamable HTTP + OAuth.",
      ),
      filePath: "~/.gemini/antigravity/mcp_config.json",
      steps: [
        t("Buka file ~/.gemini/antigravity/mcp_config.json (atau menu MCP Servers -> Manage -> View raw config).", "Open ~/.gemini/antigravity/mcp_config.json (or MCP Servers -> Manage -> View raw config)."),
        t("Gabungkan entri \"ulanganku\" di dalam objek mcpServers seperti contoh di bawah.", "Merge the \"ulanganku\" entry inside mcpServers as shown below."),
        t("Simpan file lalu klik Authorize / Connect untuk login akun Google Ulanganku.", "Save the file and click Authorize / Connect to sign in with your Ulanganku Google account."),
      ],
      codeLabel: "mcp_config.json · Antigravity",
      codeContent: JSON.stringify(
        {
          mcpServers: {
            ulanganku: {
              serverUrl: mcpUrl,
            },
          },
        },
        null,
        2,
      ),
      isJson: true,
      note: t("Mendukung semua tool Ulanganku termasuk update_exam_settings, upload_image, dan pengaturan PRO.", "Supports all Ulanganku tools including update_exam_settings, upload_image, and PRO settings."),
    },
    {
      id: "claude-desktop",
      label: "Claude Desktop",
      heading: t("Isi claude_desktop_config.json di Claude Desktop", "Add to claude_desktop_config.json in Claude Desktop"),
      summary: t(
        "Jika memakai file konfigurasi lokal Claude Desktop, gunakan jembatan mcp-remote agar autentikasi OAuth berjalan otomatis di browser.",
        "When using Claude Desktop's local config file, use mcp-remote so browser OAuth login works seamlessly.",
      ),
      filePath: "claude_desktop_config.json",
      steps: [
        t("Buka Settings -> Developer -> Edit Config di Claude Desktop.", "Open Settings -> Developer -> Edit Config in Claude Desktop."),
        t("Tempel konfigurasi di bawah ini ke dalam claude_desktop_config.json.", "Paste the configuration below into claude_desktop_config.json."),
        t("Restart Claude Desktop, lalu selesaikan login Google saat browser terbuka.", "Restart Claude Desktop, then complete the Google sign-in when the browser opens."),
      ],
      codeLabel: "claude_desktop_config.json",
      codeContent: JSON.stringify(
        {
          mcpServers: {
            ulanganku: {
              command: "npx",
              args: ["-y", "mcp-remote", mcpUrl],
            },
          },
        },
        null,
        2,
      ),
      isJson: true,
      note: t("Pengguna Claude Pro/Team juga bisa langsung memasukkan URL MCP di Settings -> Connectors tanpa Node.js.", "Claude Pro/Team users can also add the MCP URL directly in Settings -> Connectors without Node.js."),
    },
    {
      id: "cursor",
      label: "Cursor",
      heading: t("Isi mcp.json di Cursor", "Add to mcp.json in Cursor"),
      summary: t(
        "Tambahkan konfigurasi HTTP berikut ke pengaturan MCP global atau workspace Cursor Anda.",
        "Add the following HTTP configuration to your global or workspace Cursor MCP settings.",
      ),
      filePath: "~/.cursor/mcp.json",
      steps: [
        t("Buka Cursor Settings -> Tools & MCP -> Add Custom MCP, atau edit ~/.cursor/mcp.json.", "Open Cursor Settings -> Tools & MCP -> Add Custom MCP, or edit ~/.cursor/mcp.json."),
        t("Tempel objek mcpServers berikut dan simpan.", "Paste the mcpServers block below and save."),
        t("Klik Needs login / Connect di samping server ulanganku untuk autentikasi Google.", "Click Needs login / Connect next to the ulanganku server to sign in with Google."),
      ],
      codeLabel: "~/.cursor/mcp.json",
      codeContent: JSON.stringify(
        {
          mcpServers: {
            ulanganku: {
              url: mcpUrl,
            },
          },
        },
        null,
        2,
      ),
      isJson: true,
      note: t("Bisa juga diletakkan di .cursor/mcp.json dalam proyek jika hanya dipakai di workspace tertentu.", "You can also place this in a project's .cursor/mcp.json if scoped to one workspace."),
    },
    {
      id: "cli",
      label: "Claude Code & Gemini CLI",
      heading: t("Konfigurasi untuk Claude Code & Gemini CLI", "Configuration for Claude Code & Gemini CLI"),
      summary: t(
        "Untuk Gemini CLI gunakan ~/.gemini/settings.json, sedangkan Claude Code mendukung satu perintah terminal atau file .mcp.json.",
        "For Gemini CLI use ~/.gemini/settings.json, while Claude Code supports a single terminal command or .mcp.json.",
      ),
      filePath: "~/.gemini/settings.json  /  .mcp.json",
      steps: [
        t(`Claude Code: jalankan \`claude mcp add --transport http ulanganku ${mcpUrl}\` lalu jalankan \`/mcp\` untuk login OAuth.`, `Claude Code: run \`claude mcp add --transport http ulanganku ${mcpUrl}\` then run \`/mcp\` to complete OAuth login.`),
        t("Gemini CLI: tambahkan blok JSON di bawah ke ~/.gemini/settings.json lalu jalankan `/mcp auth ulanganku`.", "Gemini CLI: add the JSON block below to ~/.gemini/settings.json then run `/mcp auth ulanganku`."),
      ],
      codeLabel: "~/.gemini/settings.json",
      codeContent: JSON.stringify(
        {
          mcpServers: {
            ulanganku: {
              httpUrl: mcpUrl,
            },
          },
        },
        null,
        2,
      ),
      isJson: true,
      note: t("Untuk file .mcp.json milik Claude Code, ganti kunci \"httpUrl\" menjadi \"type\": \"http\" dan \"url\".", "For Claude Code's .mcp.json, use \"type\": \"http\" and \"url\" instead of \"httpUrl\"."),
    },
  ];

  const activePrompt = promptTargets.find((item) => item.id === promptTarget) ?? promptTargets[0];
  const activeConfig = configTargets.find((item) => item.id === configTarget) ?? configTargets[0];

  const faqs = [
    {
      q: t("Apakah murid perlu membuat akun?", "Do students need to create an account?"),
      a: t("Tidak. Murid hanya membuka tautan ulangan dan mengisi nama. Hanya guru yang masuk dengan akun Google.", "No. Students simply open the exam link and enter their name. Only teachers sign in with Google."),
    },
    {
      q: t("Bagaimana cara menyambungkan AI Agent lewat MCP?", "How do I connect an AI Agent via MCP?"),
      a: t(`Gunakan URL Remote MCP ${mcpUrl} dengan autentikasi OAuth melalui prompt atau konfigurasi mcp_config.json pada bagian MCP di atas. Setelah login dengan akun Google Anda, AI Agent dapat membuat soal, mengatur batas mengulang, hingga mengatur banner PRO secara langsung.`, `Use the Remote MCP URL ${mcpUrl} with OAuth authentication via prompt or mcp_config.json in the MCP section above. Once signed in with Google, your AI Agent can draft questions, configure retakes, and set PRO banners directly.`),
    },
    {
      q: t("Bagaimana jika koneksi murid terputus?", "What if a student loses connection?"),
      a: t("Jawaban tersimpan otomatis selama mengerjakan. Murid dapat membuka tautan yang sama dari perangkat yang sama dan melanjutkan, selama waktu pengerjaan belum habis.", "Answers are auto-saved while working. Students can reopen the same link on the same device to resume as long as time hasn't expired."),
    },
    {
      q: t("Apakah satu murid bisa mengerjakan dua kali?", "Can a student take an exam twice?"),
      a: t("Secara bawaan satu perangkat mendapat satu kesempatan. Guru bisa mengaktifkan opsi mengerjakan berkali-kali, dengan batas percobaan jika diperlukan. Setiap percobaan dicatat terpisah.", "By default each device gets one attempt. Teachers can enable retakes with an optional attempt limit. Each attempt is recorded separately."),
    },
    {
      q: t("Bisakah URL ulangan diganti setelah dipublish?", "Can the exam URL be changed after publishing?"),
      a: t("URL dikunci setelah pertama kali dipublish agar tautan yang sudah dibagikan tetap berlaku. Pilih nama yang jelas sebelum publish.", "The URL is locked once published so shared links stay valid. Pick a clear slug before publishing."),
    },
    {
      q: t("Siapa yang bisa melihat hasil ulangan?", "Who can view exam results?"),
      a: t("Hanya akun yang membuat ulangan. Murid melihat nilainya sendiri jika opsi tampilkan nilai diaktifkan.", "Only the account that created the exam. Students see their own score if 'Show score' is enabled."),
    },
  ];

  const navItems = [
    { href: "#fitur", label: t("Fitur", "Features"), isRoute: false },
    { href: "#mcp", label: t("MCP AI Agent", "MCP AI Agent"), isRoute: false },
    { href: "#cara-kerja", label: t("Cara kerja", "How it works"), isRoute: false },
    { href: "/template", label: t("Template soal", "Templates"), isRoute: true },
    { href: "#faq", label: "FAQ", isRoute: false },
  ];

  const promptTabId = `${baseId}-mode-prompt`;
  const configTabId = `${baseId}-mode-config`;

  return (
    <div className="landing">
      <header className="l-nav">
        <a href="#main-content" className="skip-link">
          {t("Langsung ke konten utama", "Skip to main content")}
        </a>
        <div className="l-container l-nav-inner">
          <Link to="/" aria-label={t("Ulanganku beranda", "Ulanganku home")}>
            <Brand />
          </Link>
          <nav className="l-nav-links" aria-label={t("Navigasi utama", "Main navigation")}>
            {navItems.map((item) =>
              item.isRoute ? (
                <Link key={item.href} to={item.href}>{item.label}</Link>
              ) : (
                <a key={item.href} href={item.href}>{item.label}</a>
              ),
            )}
          </nav>
          <div className="l-nav-actions">
            <button
              type="button"
              className="l-theme-btn"
              aria-label={activeTheme === "dark" ? t("Ganti ke tema terang", "Switch to light theme") : t("Ganti ke tema gelap", "Switch to dark theme")}
              aria-pressed={activeTheme === "dark"}
              onClick={() => setTheme(activeTheme === "dark" ? "light" : "dark")}
            >
              <Icon name={activeTheme === "dark" ? "sun" : "moon"} size={17} />
            </button>
            {user ? (
              <Link to="/dashboard" className="btn btn-primary">
                {t("Buka dashboard", "Open dashboard")}
              </Link>
            ) : (
              <Link to="/login" className="btn btn-outline">
                {t("Masuk", "Sign in")}
              </Link>
            )}
            <button
              ref={mobileToggleRef}
              type="button"
              className="l-mobile-toggle"
              aria-expanded={mobileMenuOpen}
              aria-controls={`${baseId}-mobile-nav`}
              aria-label={mobileMenuOpen ? t("Tutup menu navigasi", "Close navigation menu") : t("Buka menu navigasi", "Open navigation menu")}
              onClick={() => setMobileMenuOpen((open) => !open)}
            >
              <Icon name={mobileMenuOpen ? "close" : "menu"} size={18} />
              <span>{t("Menu", "Menu")}</span>
            </button>
          </div>
        </div>
        {mobileMenuOpen && (
          <nav id={`${baseId}-mobile-nav`} className="l-mobile-nav" aria-label={t("Navigasi seluler", "Mobile navigation")}>
            {navItems.map((item) =>
              item.isRoute ? (
                <Link key={item.href} to={item.href} onClick={() => setMobileMenuOpen(false)}>
                  {item.label}
                </Link>
              ) : (
                <a key={item.href} href={item.href} onClick={() => setMobileMenuOpen(false)}>
                  {item.label}
                </a>
              ),
            )}
          </nav>
        )}
      </header>

      <main>
        <section className="l-hero l-container">
          <div className="l-hero-copy">
            <h1 id="main-content" tabIndex={-1}>
              {t("Buat ulangan online, bagikan lewat satu tautan.", "Create online exams, share with a single link.")}
            </h1>
            <p>
              {t(
                "Dirancang untuk guru dan sekolah. Susun soal di editor atau lewat AI Agent MCP, publish, dan pantau hasilnya secara realtime tanpa akun murid.",
                "Built for teachers and schools. Draft questions in the editor or via MCP AI Agents, publish, and monitor results in real time. Students don't need an account. Just open the link and start.",
              )}
            </p>
            <div className="l-hero-actions">
              {user ? (
                <Link to="/dashboard" className="btn btn-primary btn-lg">
                  {t("Buka dashboard", "Open dashboard")}
                </Link>
              ) : (
                <a href="/api/auth/google?next=%2Fdashboard" className="btn btn-primary btn-lg">
                  <span className="google-chip">
                    <GoogleMark size={16} />
                  </span>
                  {t("Mulai dengan Google", "Start with Google")}
                </a>
              )}
              <a href="#mcp" className="btn btn-outline btn-lg">
                {t("Pasang MCP AI Agent", "Connect MCP AI Agent")}
              </a>
            </div>
            <ul className="l-hero-points">
              <li><Icon name="check" size={15} /> {t("Tanpa akun untuk murid", "No student accounts")}</li>
              <li><Icon name="check" size={15} /> {t("Nilai otomatis & AI grader", "Auto & AI grading")}</li>
              <li><Icon name="check" size={15} /> {t("Dukungan MCP + OAuth", "MCP + OAuth support")}</li>
            </ul>
          </div>

          <div className="l-mock" aria-hidden="true">
            <div className="l-mock-bar">
              <div className="l-mock-url">
                <Icon name="lock" size={12} />
                {host}/ulangan-ipa-9b
              </div>
              <span className="l-mock-tag">{t("Aktif", "Live")}</span>
            </div>
            <div className="l-mock-body">
              <div className="l-mock-top">
                <strong>{t("Penilaian Harian IPA", "Daily Science Quiz")}</strong>
                <span className="l-mock-timer"><Icon name="clock" size={13} /> 24:18</span>
              </div>
              <div className="l-mock-progress"><span /></div>
              <div className="l-mock-question">
                <small>{t("Soal 7 dari 20", "Question 7 of 20")}</small>
                <p>{t("Bagian tumbuhan yang berfungsi menyerap air dari dalam tanah adalah...", "Which part of a plant absorbs water from the soil?")}</p>
                <div className="l-mock-option">{t("Batang", "Stem")}</div>
                <div className="l-mock-option l-mock-option-on"><i /> {t("Akar", "Roots")}</div>
                <div className="l-mock-option">{t("Daun", "Leaves")}</div>
                <div className="l-mock-option">{t("Bunga", "Flower")}</div>
              </div>
            </div>
          </div>
        </section>

        <section id="fitur" className="l-section l-container">
          <div className="l-section-head">
            <span className="l-eyebrow">{t("FITUR", "FEATURES")}</span>
            <h2>{t("Semua yang dibutuhkan untuk ulangan harian", "Everything you need for daily assessments")}</h2>
            <p>{t("Sederhana untuk dipakai guru, ringan dibuka murid dari ponsel.", "Simple for teachers to use, lightweight for students on mobile.")}</p>
          </div>
          <div className="l-feature-split">
            <article className="l-feature-lead">
              <div className="l-feature-icon"><Icon name="edit" size={20} /></div>
              <h3>{t("9 tipe soal + penilaian otomatis & AI", "9 question formats + auto & AI grading")}</h3>
              <p>
                {t(
                  "Soal objektif dinilai langsung saat dikumpulkan. Jawaban singkat, isian, numerik, dan uraian dinilai oleh AI dan tetap bisa dikoreksi guru.",
                  "Objective items grade instantly on submission. Short-answer, fill-in, numeric, and essay responses are graded by AI and reviewable by teachers.",
                )}
              </p>
              <ul className="l-format-tags" aria-label={t("Daftar tipe soal", "Supported question formats")}>
                {questionFormats.map((label) => (
                  <li key={label}>{label}</li>
                ))}
              </ul>
            </article>
            <ul className="l-feature-list">
              {supportingFeatures.map((feature) => (
                <li key={feature.title} className="l-feature-row">
                  <div className="l-feature-row-icon"><Icon name={feature.icon} size={17} /></div>
                  <div>
                    <h3>{feature.title}</h3>
                    <p>{feature.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="mcp" className="l-section l-section-alt">
          <div className="l-container l-mcp-layout">
            <div className="l-mcp-copy">
              <div className="l-section-head">
                <span className="l-eyebrow">MCP AI AGENT</span>
                <h2>{t("Buat dan atur ulangan langsung dari AI Agent Anda", "Create and manage exams right from your AI Agent")}</h2>
                <p>
                  {t(
                    "Pilih cara pasang paling praktis: lewat prompt ke asisten AI atau salin konfigurasi mcp_config.json. Login memakai Google OAuth 2.1 + PKCE sehingga aman untuk akun guru.",
                    "Pick your preferred setup: paste a prompt to your AI assistant or copy mcp_config.json. Sign-in uses Google OAuth 2.1 + PKCE scoped to your teacher account.",
                  )}
                </p>
              </div>

              <div className="l-mcp-endpoint">
                <code aria-label={t("URL endpoint Remote MCP", "Remote MCP endpoint URL")}>{mcpUrl}</code>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => void handleCopy("endpoint", mcpUrl)}
                >
                  <Icon name={copyState?.key === "endpoint" && copyState.status === "ok" ? "check" : "copy"} size={14} />
                  <span>{copyState?.key === "endpoint" && copyState.status === "ok" ? t("Tersalin", "Copied") : t("Salin URL", "Copy URL")}</span>
                </button>
              </div>

              <ul className="l-mcp-caps">
                <li><Icon name="check" size={16} /> <span>{t("Susun 9 format soal + soal cerita tabel Markdown dengan kunci jawaban A/B/C/D seimbang.", "Draft 9 question types and Markdown table passages with balanced A/B/C/D keys.")}</span></li>
                <li><Icon name="check" size={16} /> <span>{t("Edit pengaturan lanjutan: boleh mengulang, batas percobaan, acak soal, tampilkan nilai, lihat soal salah, dan banner (PRO).", "Edit advanced settings: retakes, attempt limits, shuffle, score visibility, wrong-question review, and banners (PRO).")}</span></li>
                <li><Icon name="check" size={16} /> <span>{t("Berjalan di ChatGPT & Claude (Web, Desktop, Mobile App), Antigravity, Cursor, Claude Code, dan Gemini CLI.", "Works in ChatGPT & Claude (Web, Desktop, Mobile App), Antigravity, Cursor, Claude Code, and Gemini CLI.")}</span></li>
              </ul>
            </div>

            <div className="l-mcp-workbench">
              <div
                className="l-mcp-mode-tabs"
                role="tablist"
                aria-label={t("Pilih cara pemasangan MCP", "Choose MCP setup method")}
                onKeyDown={(event) => handleTabListKeyDown(event, ["prompt", "config"] as const, mcpMode, setMcpMode)}
              >
                <button
                  type="button"
                  role="tab"
                  id={promptTabId}
                  aria-selected={mcpMode === "prompt"}
                  tabIndex={mcpMode === "prompt" ? 0 : -1}
                  className="l-mcp-mode-tab"
                  onClick={() => setMcpMode("prompt")}
                >
                  <Icon name="sparkle" size={15} />
                  <span>{t("Opsi 1: Lewat Prompt", "Option 1: Via Prompt")}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  id={configTabId}
                  aria-selected={mcpMode === "config"}
                  tabIndex={mcpMode === "config" ? 0 : -1}
                  className="l-mcp-mode-tab"
                  onClick={() => setMcpMode("config")}
                >
                  <Icon name="code" size={15} />
                  <span>{t("Opsi 2: Isi mcp_config.json", "Option 2: Edit mcp_config.json")}</span>
                </button>
              </div>

              <div role="tabpanel" aria-labelledby={promptTabId} hidden={mcpMode !== "prompt"}>
                <div
                  className="l-mcp-client-tabs"
                  role="tablist"
                  aria-label={t("Pilih AI Agent untuk setup lewat prompt", "Choose AI Agent for prompt setup")}
                  onKeyDown={(event) =>
                    handleTabListKeyDown(
                      event,
                      promptTargets.map((item) => item.id),
                      promptTarget,
                      setPromptTarget,
                    )
                  }
                >
                  {promptTargets.map((item) => {
                    const selected = item.id === promptTarget;
                    const tabId = `${baseId}-prompt-${item.id}`;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        id={tabId}
                        aria-selected={selected}
                        tabIndex={selected ? 0 : -1}
                        className="l-mcp-client-tab"
                        onClick={() => setPromptTarget(item.id)}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>

                {promptTargets.map((item) => {
                  const selected = item.id === promptTarget;
                  const tabId = `${baseId}-prompt-${item.id}`;
                  const copyKey = `prompt-${item.id}`;
                  return (
                    <div key={item.id} role="tabpanel" aria-labelledby={tabId} hidden={!selected}>
                      <div className="l-mcp-panel-inner">
                        <div className="l-mcp-panel-head">
                          <h3>{item.heading}</h3>
                          <p>{item.summary}</p>
                        </div>
                        <ol className="l-mcp-steps">
                          {item.steps.map((step) => (
                            <li key={step}>{step}</li>
                          ))}
                        </ol>
                        <div className="l-mcp-code-box">
                          <div className="l-mcp-code-head">
                            <span className="l-mcp-code-label">{item.codeLabel}</span>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => void handleCopy(copyKey, item.promptText)}
                            >
                              <Icon name={copyState?.key === copyKey && copyState.status === "ok" ? "check" : "copy"} size={14} />
                              <span>{copyState?.key === copyKey && copyState.status === "ok" ? t("Tersalin", "Copied") : t("Salin prompt", "Copy prompt")}</span>
                            </button>
                          </div>
                          <pre><code>{item.promptText}</code></pre>
                        </div>
                        <p className="l-mcp-note">{item.note}</p>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div role="tabpanel" aria-labelledby={configTabId} hidden={mcpMode !== "config"}>
                <div
                  className="l-mcp-client-tabs"
                  role="tablist"
                  aria-label={t("Pilih aplikasi untuk konfigurasi MCP", "Choose app for MCP config")}
                  onKeyDown={(event) =>
                    handleTabListKeyDown(
                      event,
                      configTargets.map((item) => item.id),
                      configTarget,
                      setConfigTarget,
                    )
                  }
                >
                  {configTargets.map((item) => {
                    const selected = item.id === configTarget;
                    const tabId = `${baseId}-config-${item.id}`;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        id={tabId}
                        aria-selected={selected}
                        tabIndex={selected ? 0 : -1}
                        className="l-mcp-client-tab"
                        onClick={() => setConfigTarget(item.id)}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>

                {configTargets.map((item) => {
                  const selected = item.id === configTarget;
                  const tabId = `${baseId}-config-${item.id}`;
                  const copyKey = `config-${item.id}`;
                  const copyPayload = item.id === "web-mobile" ? mcpUrl : item.codeContent;
                  return (
                    <div key={item.id} role="tabpanel" aria-labelledby={tabId} hidden={!selected}>
                      <div className="l-mcp-panel-inner">
                        <div className="l-mcp-panel-head">
                          <h3>{item.heading}</h3>
                          <p>{item.summary}</p>
                        </div>
                        <ol className="l-mcp-steps">
                          {item.steps.map((step) => (
                            <li key={step}>{step}</li>
                          ))}
                        </ol>
                        <div className={`l-mcp-code-box ${item.isJson ? "l-mcp-code-json" : ""}`}>
                          <div className="l-mcp-code-head">
                            <span className="l-mcp-code-label" title={item.filePath}>{item.codeLabel}</span>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => void handleCopy(copyKey, copyPayload)}
                            >
                              <Icon name={copyState?.key === copyKey && copyState.status === "ok" ? "check" : "copy"} size={14} />
                              <span>
                                {copyState?.key === copyKey && copyState.status === "ok"
                                  ? t("Tersalin", "Copied")
                                  : item.id === "web-mobile"
                                    ? t("Salin URL", "Copy URL")
                                    : t("Salin JSON", "Copy JSON")}
                              </span>
                            </button>
                          </div>
                          <pre><code>{item.codeContent}</code></pre>
                        </div>
                        <p className="l-mcp-note">{item.note}</p>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="l-mcp-panel-inner" style={{ paddingTop: 0 }}>
                <div
                  className={`l-mcp-status ${copyState?.status === "err" ? "l-mcp-status-err" : ""}`}
                  role="status"
                  aria-live="polite"
                >
                  {copyState ? (
                    <>
                      <Icon name={copyState.status === "ok" ? "check" : "alert"} size={14} />
                      <span>
                        {copyState.status === "ok"
                          ? t("Berhasil disalin ke clipboard.", "Copied to clipboard.")
                          : t("Gagal menyalin otomatis. Pilih dan salin teks secara manual.", "Could not copy automatically. Select and copy the text manually.")}
                      </span>
                    </>
                  ) : (
                    <span className="muted">
                      {mcpMode === "prompt"
                        ? t(`Aktif: ${activePrompt.label}`, `Active: ${activePrompt.label}`)
                        : t(`Target: ${activeConfig.filePath}`, `Target: ${activeConfig.filePath}`)}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="cara-kerja" className="l-section l-container">
          <div className="l-section-head">
            <span className="l-eyebrow">{t("CARA KERJA", "HOW IT WORKS")}</span>
            <h2>{t("Dari penyusunan soal sampai nilai keluar", "From drafting questions to publishing results")}</h2>
          </div>
          <ol className="l-workflow">
            {workflowSteps.map((step) => (
              <li key={step.num}>
                <span className="l-workflow-num">{step.num}</span>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </li>
            ))}
          </ol>
          <div className="l-url-demo">
            <span>{t("Tautan ulangan mengikuti alamat situs ini:", "Exam links follow this site's address:")}</span>
            <code>{host}/<b>{t("nama-ulangan", "exam-slug")}</b></code>
          </div>
        </section>

        <section id="faq" className="l-section l-section-alt">
          <div className="l-container l-faq-wrap">
            <div className="l-section-head">
              <span className="l-eyebrow">FAQ</span>
              <h2>{t("Pertanyaan yang sering muncul", "Frequently asked questions")}</h2>
            </div>
            <div className="l-faq">
              {faqs.map((item) => (
                <details key={item.q}>
                  <summary>{item.q}<Icon name="chevron" size={16} /></summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="l-container l-section" style={{ paddingBottom: 0 }}>
          <div className="l-cta">
            <div>
              <h2>{t("Siap membuat ulangan pertama?", "Ready to create your first exam?")}</h2>
              <p>{t("Masuk dengan Google dan susun soal dalam beberapa menit.", "Sign in with Google and build questions in minutes.")}</p>
            </div>
            {user ? (
              <Link to="/dashboard" className="btn btn-light btn-lg">{t("Buka dashboard", "Open dashboard")}</Link>
            ) : (
              <a href="/api/auth/google?next=%2Fdashboard" className="btn btn-light btn-lg">
                <span className="google-chip"><GoogleMark size={16} /></span>
                {t("Mulai dengan Google", "Start with Google")}
              </a>
            )}
          </div>
        </section>
      </main>

      <footer className="l-footer">
        <div className="l-container l-footer-inner">
          <Brand size={24} />
          <nav className="l-footer-links" aria-label={t("Tautan footer", "Footer links")}>
            {navItems.map((item) =>
              item.isRoute ? (
                <Link key={item.href} to={item.href}>{item.label}</Link>
              ) : (
                <a key={item.href} href={item.href}>{item.label}</a>
              ),
            )}
          </nav>
          <span>© {new Date().getFullYear()} Ulanganku. {t("Platform ulangan digital untuk sekolah.", "Digital exam platform for schools.")}</span>
        </div>
      </footer>
      <DeferredChatbot context="landing" />
    </div>
  );
}
