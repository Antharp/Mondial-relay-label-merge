// src/popup.ts

interface LabelInput {
  pdfSource: string; // URL ou data:URL
  note: string; // texte de description
}

interface DraftRow {
  url: string;
  note: string;
  pdfSource?: string;
  fileName?: string;
}

type UiLanguage = "fr" | "en";

const translations = {
  fr: {
    appTitle: "Mondial Relay A4 Merge",
    lead: "Ajoute jusqu'a 4 etiquettes (URL ou fichier) + un texte pour chaque colis.",
    rowTitle: "Etiquette",
    urlLabel: "URL du PDF (Mondial Relay, colissimo, chronopost etc.)",
    fileLabel: "ou importer un fichier PDF",
    noteLabel: "Texte de description (jeu, contenu...)",
    notePlaceholder: "Ex : Zelda BOTW - Vinted #1234",
    fileSaved: "Fichier sauvegarde",
    add: "Ajouter un bon",
    generate: "Generer la feuille A4",
    openPage: "Ouvrir en pleine page",
    options: "Options",
    openStandalone: "Ouvrir en pleine page quand je clique sur l'extension",
    openStandaloneHelp: "Active cette option si tu veux eviter que le popup se ferme quand tu cliques ailleurs.",
    clearAll: "Vider toutes les etiquettes",
    preparing: "Preparation de la feuille...",
    addAtLeastOne: "Ajoute au moins une etiquette.",
    openingPrint: "Ouverture de la page d'impression...",
    cleared: "Etiquettes videes.",
    errorPrefix: "Erreur :",
    switchLanguageTitle: "Switch to English",
    flag: "\u{1F1EC}\u{1F1E7}",
    htmlLang: "fr"
  },
  en: {
    appTitle: "A4 Label Merger",
    lead: "Add up to 4 labels (URL or file) plus a note for each parcel.",
    rowTitle: "Label",
    urlLabel: "PDF URL (Mondial Relay, Colissimo, Chronopost, etc.)",
    fileLabel: "or import a PDF file",
    noteLabel: "Description text (game, contents...)",
    notePlaceholder: "Ex: Zelda BOTW - Vinted #1234",
    fileSaved: "Saved file",
    add: "Add a label",
    generate: "Generate A4 sheet",
    openPage: "Open full page",
    options: "Options",
    openStandalone: "Open full page when I click the extension",
    openStandaloneHelp: "Enable this if you want to avoid the popup closing when you click elsewhere.",
    clearAll: "Clear all labels",
    preparing: "Preparing the sheet...",
    addAtLeastOne: "Add at least one label.",
    openingPrint: "Opening the print page...",
    cleared: "Labels cleared.",
    errorPrefix: "Error:",
    switchLanguageTitle: "Passer en francais",
    flag: "\u{1F1EB}\u{1F1F7}",
    htmlLang: "en"
  }
} as const;

type TranslationKey = keyof typeof translations.fr;

const LABELS_STORAGE_KEY = "labelsToPrint";
const DRAFT_STORAGE_KEY = "popupDraft";
const OPEN_STANDALONE_STORAGE_KEY = "openStandaloneByDefault";
const UI_LANGUAGE_STORAGE_KEY = "uiLanguage";
const DEFAULT_ROW_COUNT = 4;

const rowsContainer = document.getElementById("rows") as HTMLDivElement;
const appTitle = document.getElementById("appTitle") as HTMLHeadingElement | null;
const leadText = document.getElementById("leadText") as HTMLParagraphElement | null;
const generateButton = document.getElementById("generate") as HTMLButtonElement;
const addButton = document.getElementById("add") as HTMLButtonElement;
const openPageButton = document.getElementById("openPage") as HTMLButtonElement | null;
const openStandaloneDefaultInput = document.getElementById("openStandaloneDefault") as HTMLInputElement | null;
const clearAllButton = document.getElementById("clearAll") as HTMLButtonElement | null;
const languageToggleButton = document.getElementById("languageToggle") as HTMLButtonElement | null;
const optionsTitle = document.getElementById("optionsTitle") as HTMLDivElement | null;
const openStandaloneLabel = document.getElementById("openStandaloneLabel") as HTMLSpanElement | null;
const openStandaloneHelp = document.getElementById("openStandaloneHelp") as HTMLParagraphElement | null;
const statusEl = document.getElementById("status") as HTMLDivElement;

let nextIndex = 1;
let saveDraftTimer: number | undefined;
let currentLanguage: UiLanguage = "fr";

function t(key: TranslationKey): string {
  return translations[currentLanguage][key];
}

function createRow(index: number, draft?: DraftRow): void {
  const row = document.createElement("div");
  row.className = "row";
  if (draft?.pdfSource) row.dataset.pdfSource = draft.pdfSource;
  if (draft?.fileName) row.dataset.fileName = draft.fileName;

  row.innerHTML = `
    <div class="row-title">${t("rowTitle")} ${index}</div>
    <label>${t("urlLabel")}</label>
    <input type="url" class="pdf-url" placeholder="https://..." />
    <label>${t("fileLabel")}</label>
    <input type="file" class="pdf-file" accept="application/pdf" />
    <div class="file-draft"></div>
    <label>${t("noteLabel")}</label>
    <input type="text" class="pdf-note" placeholder="${t("notePlaceholder")}" />
  `;

  rowsContainer.appendChild(row);

  const urlInput = row.querySelector(".pdf-url") as HTMLInputElement;
  const fileInput = row.querySelector(".pdf-file") as HTMLInputElement;
  const noteInput = row.querySelector(".pdf-note") as HTMLInputElement;

  urlInput.value = draft?.url ?? "";
  noteInput.value = draft?.note ?? "";
  refreshFileDraftStatus(row);

  urlInput.addEventListener("input", scheduleSaveDraft);
  noteInput.addEventListener("input", scheduleSaveDraft);
  fileInput.addEventListener("change", () => {
    void onFileInputChange(row, fileInput);
  });
}

// Convertit un fichier PDF vers une data:URL.
function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const result = reader.result;
      if (typeof result === "string") {
        resolve(result);
      } else {
        reject(new Error("Lecture fichier echouee"));
      }
    };
    reader.readAsDataURL(file);
  });
}

function refreshFileDraftStatus(row: HTMLElement): void {
  const status = row.querySelector(".file-draft") as HTMLDivElement | null;
  if (!status) return;

  const fileName = row.dataset.fileName;
  status.textContent = fileName ? `${t("fileSaved")} : ${fileName}` : "";
}

async function onFileInputChange(row: HTMLElement, fileInput: HTMLInputElement): Promise<void> {
  const file = fileInput.files?.[0];
  if (!file) return;

  row.dataset.pdfSource = await fileToDataUrl(file);
  row.dataset.fileName = file.name;
  refreshFileDraftStatus(row);
  scheduleSaveDraft();
}

function getDraftRows(): DraftRow[] {
  const rows = Array.from(rowsContainer.getElementsByClassName("row")) as HTMLElement[];

  return rows.map((row) => {
    const urlInput = row.querySelector(".pdf-url") as HTMLInputElement;
    const noteInput = row.querySelector(".pdf-note") as HTMLInputElement;

    return {
      url: urlInput.value.trim(),
      note: noteInput.value.trim(),
      pdfSource: row.dataset.pdfSource,
      fileName: row.dataset.fileName
    };
  });
}

function scheduleSaveDraft(): void {
  if (saveDraftTimer !== undefined) window.clearTimeout(saveDraftTimer);
  saveDraftTimer = window.setTimeout(() => {
    void saveDraft();
  }, 250);
}

async function saveDraft(): Promise<void> {
  await chrome.storage.local.set({ [DRAFT_STORAGE_KEY]: getDraftRows() });
}

async function clearDraft(): Promise<void> {
  await chrome.storage.local.remove(DRAFT_STORAGE_KEY);
}

function resetRows(): void {
  rowsContainer.innerHTML = "";
  nextIndex = 1;

  for (let i = 0; i < DEFAULT_ROW_COUNT; i++) {
    createRow(nextIndex++);
  }
}

function renderRows(draftRows: DraftRow[]): void {
  rowsContainer.innerHTML = "";
  nextIndex = 1;
  const rowCount = Math.max(DEFAULT_ROW_COUNT, draftRows.length);

  for (let i = 0; i < rowCount; i++) {
    createRow(nextIndex++, draftRows[i]);
  }
}

async function clearAllLabels(): Promise<void> {
  await chrome.storage.local.remove([DRAFT_STORAGE_KEY, LABELS_STORAGE_KEY]);
  resetRows();
  statusEl.textContent = t("cleared");
}

async function loadDraft(): Promise<DraftRow[]> {
  const result = await chrome.storage.local.get(DRAFT_STORAGE_KEY);
  return (result[DRAFT_STORAGE_KEY] ?? []) as DraftRow[];
}

async function collectLabels(): Promise<LabelInput[]> {
  const rows = Array.from(rowsContainer.getElementsByClassName("row")) as HTMLElement[];
  const labels: LabelInput[] = [];

  for (const row of rows) {
    const urlInput = row.querySelector(".pdf-url") as HTMLInputElement;
    const fileInput = row.querySelector(".pdf-file") as HTMLInputElement;
    const noteInput = row.querySelector(".pdf-note") as HTMLInputElement;

    const urlValue = urlInput.value.trim();
    const file = fileInput.files?.[0];
    const note = noteInput.value.trim();

    let pdfSource = "";

    if (file) {
      // Priorite au fichier actuellement selectionne.
      pdfSource = await fileToDataUrl(file);
      row.dataset.pdfSource = pdfSource;
      row.dataset.fileName = file.name;
    } else if (urlValue !== "") {
      pdfSource = urlValue;
    } else if (row.dataset.pdfSource) {
      pdfSource = row.dataset.pdfSource;
    }

    if (pdfSource !== "") {
      labels.push({
        pdfSource,
        note
      });
    }
  }

  await saveDraft();
  return labels;
}

async function onGenerateClick(): Promise<void> {
  statusEl.textContent = t("preparing");

  try {
    const labels = await collectLabels();

    if (labels.length === 0) {
      statusEl.textContent = t("addAtLeastOne");
      return;
    }

    await chrome.storage.local.set({ [LABELS_STORAGE_KEY]: labels });
    await clearDraft();

    statusEl.textContent = t("openingPrint");
    chrome.tabs.create({ url: chrome.runtime.getURL("print.html") });
  } catch (err: any) {
    console.error(err);
    statusEl.textContent = `${t("errorPrefix")} ${err?.message ?? "inconnue"}`;
  }
}

async function openStandalonePage(): Promise<void> {
  await saveDraft();
  chrome.tabs.create({ url: chrome.runtime.getURL("popup.html?standalone=1") });
}

async function loadOpenStandaloneDefault(): Promise<boolean> {
  const result = await chrome.storage.local.get(OPEN_STANDALONE_STORAGE_KEY);
  return Boolean(result[OPEN_STANDALONE_STORAGE_KEY]);
}

async function setOpenStandaloneDefault(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [OPEN_STANDALONE_STORAGE_KEY]: enabled });
  await chrome.action.setPopup({ popup: enabled ? "" : "popup.html" });
}

async function loadLanguage(): Promise<UiLanguage> {
  const result = await chrome.storage.local.get(UI_LANGUAGE_STORAGE_KEY);
  return result[UI_LANGUAGE_STORAGE_KEY] === "en" ? "en" : "fr";
}

async function setLanguage(language: UiLanguage): Promise<void> {
  currentLanguage = language;
  await chrome.storage.local.set({ [UI_LANGUAGE_STORAGE_KEY]: language });
  applyTranslations();
  renderRows(getDraftRows());
  await saveDraft();
}

function applyTranslations(): void {
  document.documentElement.lang = t("htmlLang");
  if (appTitle) appTitle.textContent = t("appTitle");
  if (leadText) leadText.textContent = t("lead");
  addButton.textContent = t("add");
  addButton.title = t("add");
  generateButton.textContent = t("generate");
  if (openPageButton) openPageButton.textContent = t("openPage");
  if (optionsTitle) optionsTitle.textContent = t("options");
  if (openStandaloneLabel) openStandaloneLabel.textContent = t("openStandalone");
  if (openStandaloneHelp) openStandaloneHelp.textContent = t("openStandaloneHelp");
  if (clearAllButton) clearAllButton.textContent = t("clearAll");
  if (languageToggleButton) {
    languageToggleButton.replaceChildren();
    const flag = document.createElement("span");
    flag.className = "flag-icon";
    flag.innerHTML = currentLanguage === "fr" ? getUkFlagSvg() : getFrFlagSvg();
    languageToggleButton.appendChild(flag);
    languageToggleButton.title = t("switchLanguageTitle");
    languageToggleButton.setAttribute("aria-label", t("switchLanguageTitle"));
  }
}

function getFrFlagSvg(): string {
  return `
    <svg viewBox="0 0 24 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect width="8" height="16" fill="#0055A4"/>
      <rect x="8" width="8" height="16" fill="#FFFFFF"/>
      <rect x="16" width="8" height="16" fill="#EF4135"/>
    </svg>
  `;
}

function getUkFlagSvg(): string {
  return `
    <svg viewBox="0 0 60 40" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <clipPath id="uk-clip"><rect width="60" height="40"/></clipPath>
      <g clip-path="url(#uk-clip)">
        <rect width="60" height="40" fill="#012169"/>
        <path d="M0 0 60 40M60 0 0 40" stroke="#FFF" stroke-width="8"/>
        <path d="M0 0 60 40M60 0 0 40" stroke="#C8102E" stroke-width="4"/>
        <path d="M30 0v40M0 20h60" stroke="#FFF" stroke-width="13"/>
        <path d="M30 0v40M0 20h60" stroke="#C8102E" stroke-width="7"/>
      </g>
    </svg>
  `;
}

async function init(): Promise<void> {
  if (new URLSearchParams(window.location.search).has("standalone")) {
    document.body.classList.add("standalone");
  }

  currentLanguage = await loadLanguage();
  applyTranslations();

  const openStandaloneDefault = await loadOpenStandaloneDefault();
  if (openStandaloneDefaultInput) {
    openStandaloneDefaultInput.checked = openStandaloneDefault;
  }
  await chrome.action.setPopup({ popup: openStandaloneDefault ? "" : "popup.html" });

  renderRows(await loadDraft());

  generateButton.addEventListener("click", () => {
    void onGenerateClick();
  });

  addButton.addEventListener("click", () => {
    createRow(nextIndex++);
    scheduleSaveDraft();
  });

  openPageButton?.addEventListener("click", () => {
    void openStandalonePage();
  });

  openStandaloneDefaultInput?.addEventListener("change", () => {
    void setOpenStandaloneDefault(openStandaloneDefaultInput.checked);
  });

  clearAllButton?.addEventListener("click", () => {
    void clearAllLabels();
  });

  languageToggleButton?.addEventListener("click", () => {
    void setLanguage(currentLanguage === "fr" ? "en" : "fr");
  });
}

document.addEventListener("DOMContentLoaded", () => {
  void init();
});

export {};
