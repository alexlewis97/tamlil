export interface LangRow {
  name: string;
  nameHe: string;
  codes: string;
  pack: string;
  size: string;
  fleurs: string;
  cv: string;
  bundled: boolean;
}

const BUNDLED = new Set(["he.tzf.gz", "en-ru-uk.tzf.gz"]);

function row(
  name: string,
  nameHe: string,
  codes: string,
  pack: string,
  size: string,
  fleurs: string,
  cv: string,
): LangRow {
  return { name, nameHe, codes, pack, size, fleurs, cv, bundled: BUNDLED.has(pack) };
}

/** Published TinyASR pack table (upstream README). Script variants are listed separately. */
export const LANGUAGES: LangRow[] = [
  row("Hebrew", "עברית", "he", "he.tzf.gz", "36.0 MiB", "20.3 / 9.5", "16.9 / 5.5"),
  row("English", "אנגלית", "en", "en-ru-uk.tzf.gz", "31.9 MiB", "7.8 / 3.4", "13.5 / 6.6"),
  row("Russian", "רוסית", "ru", "en-ru-uk.tzf.gz", "31.9 MiB", "5.1 / 1.4", "15.3 / 5.4"),
  row("Ukrainian", "אוקראינית", "uk", "en-ru-uk.tzf.gz", "31.9 MiB", "6.5 / 1.8", "—"),
  row("Chinese (Simplified)", "סינית מפושטת", "zh-Hans", "zh.tzf.gz", "35.5 MiB", "10.0", "13.1"),
  row("Chinese (Traditional)", "סינית מסורתית", "zh-Hant", "zh.tzf.gz", "35.5 MiB", "9.0", "—"),
  row("Hindi", "הינדי", "hi", "hi-mr-ur.tzf.gz", "30.4 MiB", "10.4 / 3.9", "10.8 / 4.1"),
  row("Urdu", "אורדו", "ur", "hi-mr-ur.tzf.gz", "30.4 MiB", "13.1 / 4.6", "—"),
  row("Marathi", "מראטהית", "mr", "hi-mr-ur.tzf.gz", "30.4 MiB", "18.2 / 5.5", "—"),
  row("Spanish", "ספרדית", "es", "en-es-it-pt.tzf.gz", "30.7 MiB", "5.7 / 2.0", "8.9 / 3.3"),
  row("Portuguese", "פורטוגזית", "pt", "en-es-it-pt.tzf.gz", "30.7 MiB", "6.5 / 2.2", "9.1 / 3.5"),
  row("Italian", "איטלקית", "it", "en-es-it-pt.tzf.gz", "30.7 MiB", "4.9 / 1.3", "7.5 / 2.3"),
  row("Arabic", "ערבית", "ar", "ar.tzf.gz", "29.8 MiB", "5.0 / 2.0", "—"),
  row("French", "צרפתית", "fr", "fr-de.tzf.gz", "30.8 MiB", "8.8 / 3.0", "13.6 / 5.0"),
  row("German", "גרמנית", "de", "fr-de.tzf.gz", "30.8 MiB", "7.7 / 2.1", "9.4 / 2.9"),
  row("Bengali", "בנגלית", "bn", "bn.tzf.gz", "34.2 MiB", "14.4 / 4.6", "—"),
  row("Indonesian", "אינדונזית", "id", "id-ms.tzf.gz", "29.9 MiB", "5.9 / 1.9", "9.9 / 4.9"),
  row("Malay", "מלאית", "ms", "id-ms.tzf.gz", "29.9 MiB", "8.5 / 2.5", "—"),
  row("Japanese (Kanji + Kana)", "יפנית", "ja", "ja.tzf.gz", "37.0 MiB", "7.7", "15.1"),
  row("Japanese (Hiragana)", "יפנית (הירגאנה)", "ja", "ja.tzf.gz", "37.0 MiB", "5.4", "—"),
  row("Japanese (Katakana)", "יפנית (קטקאנה)", "ja", "ja.tzf.gz", "37.0 MiB", "5.4", "—"),
  row("Telugu", "טלוגו", "te", "ta-te-kn-ml.tzf.gz", "37.0 MiB", "21.2 / 5.9", "—"),
  row("Tamil", "טמילית", "ta", "ta-te-kn-ml.tzf.gz", "37.0 MiB", "25.0 / 8.2", "—"),
  row("Kannada", "קנאדה", "kn", "ta-te-kn-ml.tzf.gz", "37.0 MiB", "19.0 / 6.1", "—"),
  row("Malayalam", "מלאיאלאם", "ml", "ta-te-kn-ml.tzf.gz", "37.0 MiB", "18.7 / 5.7", "—"),
  row("Turkish", "טורקית", "tr", "tr-az.tzf.gz", "29.9 MiB", "7.5 / 2.1", "11.7 / 3.4"),
  row("Azerbaijani", "אזרית", "az", "tr-az.tzf.gz", "29.9 MiB", "10.6 / 3.1", "—"),
  row("Cantonese", "קנטונזית", "yue", "yue.tzf.gz", "37.9 MiB", "11.1", "9.5"),
  row("Vietnamese", "וייטנאמית", "vi", "vi.tzf.gz", "35.1 MiB", "6.8 / 4.0", "13.2 / 7.7"),
  row("Korean", "קוריאנית", "ko", "ko.tzf.gz", "36.0 MiB", "5.5", "5.1"),
  row("Persian", "פרסית", "fa", "fa.tzf.gz", "34.2 MiB", "5.5 / 1.9", "—"),
  row("Punjabi", "פנג'אבי", "pa", "gu-bn-pa-si-or-as.tzf.gz", "36.5 MiB", "16.6 / 6.9", "—"),
  row("Sinhala", "סינהלה", "si", "gu-bn-pa-si-or-as.tzf.gz", "36.5 MiB", "—", "—"),
  row("Gujarati", "גוג'ראטית", "gu", "gu-bn-pa-si-or-as.tzf.gz", "36.5 MiB", "17.6 / 5.0", "—"),
  row("Odia", "אודיה", "or", "gu-bn-pa-si-or-as.tzf.gz", "36.5 MiB", "19.7 / 4.7", "—"),
  row("Assamese", "אסאמית", "as", "gu-bn-pa-si-or-as.tzf.gz", "36.5 MiB", "19.5 / 5.4", "—"),
  row("Thai", "תאית", "th", "th-lo.tzf.gz", "35.1 MiB", "8.7", "4.8"),
  row("Lao", "לאית", "lo", "th-lo.tzf.gz", "35.1 MiB", "15.0", "—"),
  row("Amharic", "אמהרית", "am", "am.tzf.gz", "35.0 MiB", "17.8 / 5.0", "—"),
  row("Burmese", "בורמזית", "my", "my.tzf.gz", "34.2 MiB", "6.8", "—"),
  row("Polish", "פולנית", "pl", "pl-cs-sk.tzf.gz", "30.3 MiB", "7.0 / 2.2", "10.6 / 4.0"),
  row("Czech", "צ'כית", "cs", "pl-cs-sk.tzf.gz", "30.3 MiB", "7.5 / 2.3", "—"),
  row("Slovak", "סלובקית", "sk", "pl-cs-sk.tzf.gz", "30.3 MiB", "5.6 / 2.0", "—"),
  row("Uzbek (Latin)", "אוזבקית (לטינית)", "uz", "uz.tzf.gz", "32.6 MiB", "10.1 / 2.4", "—"),
  row("Uzbek (Mixed)", "אוזבקית (מעורבת)", "uz", "uz.tzf.gz", "32.6 MiB", "9.7", "—"),
  row("Uzbek (Cyrillic)", "אוזבקית (קירילית)", "uz", "uz.tzf.gz", "32.6 MiB", "10.0", "—"),
  row("Romanian", "רומנית", "ro", "ro-sq.tzf.gz", "35.1 MiB", "10.9 / 3.8", "—"),
  row("Albanian", "אלבנית", "sq", "ro-sq.tzf.gz", "35.1 MiB", "—", "12.8 / 3.2"),
  row("Dutch", "הולנדית", "nl", "nl-sv-no-da-is-af.tzf.gz", "36.5 MiB", "11.3 / 3.6", "6.9 / 2.9"),
  row("Afrikaans", "אפריקאנס", "af", "nl-sv-no-da-is-af.tzf.gz", "36.5 MiB", "18.8 / 8.1", "—"),
  row("Swedish", "שוודית", "sv", "nl-sv-no-da-is-af.tzf.gz", "36.5 MiB", "14.5 / 4.5", "16.9 / 7.9"),
  row("Danish", "דנית", "da", "nl-sv-no-da-is-af.tzf.gz", "36.5 MiB", "16.8 / 8.2", "20.4 / 9.2"),
  row("Norwegian (Bokmål)", "נורווגית (בוקמול)", "nb", "nl-sv-no-da-is-af.tzf.gz", "36.5 MiB", "9.5 / 4.2", "18.2 / 9.9"),
  row("Norwegian (Nynorsk)", "נורווגית (נינורשק)", "nn", "nl-sv-no-da-is-af.tzf.gz", "36.5 MiB", "—", "27.2"),
  row("Icelandic", "איסלנדית", "is", "nl-sv-no-da-is-af.tzf.gz", "36.5 MiB", "10.8 / 4.3", "—"),
  row("Khmer", "חמרית", "km", "en-km.tzf.gz", "28.7 MiB", "8.6", "—"),
  row("Kazakh", "קזחית", "kk", "kk-ky.tzf.gz", "36.0 MiB", "7.9 / 2.4", "—"),
  row("Kyrgyz", "קירגיזית", "ky", "kk-ky.tzf.gz", "36.0 MiB", "10.4 / 4.3", "—"),
  row("Kurdish (Kurmanji)", "כורדית (קורמאנג'י)", "kmr", "ku.tzf.gz", "35.1 MiB", "34.8 / 14.9", "—"),
  row("Kurdish (Sorani)", "כורדית (סוראני)", "ckb", "ku.tzf.gz", "35.1 MiB", "27.8 / 7.3", "—"),
  row("Greek", "יוונית", "el", "el.tzf.gz", "34.2 MiB", "10.6 / 5.2", "—"),
  row("Hungarian", "הונגרית", "hu", "hu-fi-et.tzf.gz", "36.0 MiB", "13.6 / 3.5", "—"),
  row("Finnish", "פינית", "fi", "hu-fi-et.tzf.gz", "36.0 MiB", "9.1 / 2.1", "—"),
  row("Estonian", "אסטונית", "et", "hu-fi-et.tzf.gz", "36.0 MiB", "9.7 / 2.3", "—"),
  row("Serbian (Cyrillic)", "סרבית (קירילית)", "sr", "bg-sr-hr-bs-sl-mk.tzf.gz", "35.1 MiB", "6.4 / 2.0", "—"),
  row("Serbian (Latin)", "סרבית (לטינית)", "sr-Latn", "bg-sr-hr-bs-sl-mk.tzf.gz", "35.1 MiB", "6.4", "—"),
  row("Bulgarian", "בולגרית", "bg", "bg-sr-hr-bs-sl-mk.tzf.gz", "35.1 MiB", "9.2 / 2.9", "—"),
  row("Croatian", "קרואטית", "hr", "bg-sr-hr-bs-sl-mk.tzf.gz", "35.1 MiB", "8.7 / 2.8", "—"),
  row("Slovenian", "סלובנית", "sl", "bg-sr-hr-bs-sl-mk.tzf.gz", "35.1 MiB", "10.3 / 3.6", "—"),
  row("Bosnian", "בוסנית", "bs", "bg-sr-hr-bs-sl-mk.tzf.gz", "35.1 MiB", "8.2 / 2.5", "—"),
  row("Macedonian", "מקדונית", "mk", "bg-sr-hr-bs-sl-mk.tzf.gz", "35.1 MiB", "6.0 / 2.1", "—"),
  row("Tajik", "טג'יקית", "tg", "tg.tzf.gz", "35.0 MiB", "11.8 / 5.2", "—"),
  row("Turkmen", "טורקמנית", "tk", "tk.tzf.gz", "35.1 MiB", "—", "14.9 / 3.4"),
  row("Armenian", "ארמנית", "hy", "ka-hy.tzf.gz", "35.1 MiB", "13.5 / 3.6", "—"),
  row("Georgian", "גאורגית", "ka", "ka-hy.tzf.gz", "35.1 MiB", "13.2 / 3.3", "—"),
  row("Tatar", "טטרית", "tt", "tt-ba.tzf.gz", "36.0 MiB", "—", "6.5 / 3.0"),
  row("Bashkir", "בשקירית", "ba", "tt-ba.tzf.gz", "36.0 MiB", "—", "6.3 / 2.2"),
  row("Mongolian", "מונגולית", "mn", "mn.tzf.gz", "35.0 MiB", "11.9 / 4.5", "—"),
  row("Belarusian", "בלארוסית", "be", "be.tzf.gz", "35.1 MiB", "10.6 / 4.1", "—"),
  row("Lithuanian", "ליטאית", "lt", "lt-lv.tzf.gz", "35.1 MiB", "12.1 / 5.6", "—"),
  row("Latvian", "לטבית", "lv", "lt-lv.tzf.gz", "35.1 MiB", "6.8 / 1.9", "—"),
];

export interface Pack {
  file: string;
  langs: string[];
  labelHe: string;
  labelEn: string;
}

export const PACKS: Pack[] = [
  { file: "he.tzf", langs: ["he"], labelHe: "עברית", labelEn: "Hebrew" },
  { file: "en-ru-uk.tzf", langs: ["en", "ru", "uk"], labelHe: "אנגלית, רוסית, אוקראינית", labelEn: "English, Russian, Ukrainian" },
];

export const MODEL_OF: Record<string, string> = {
  he: "he.tzf",
  en: "en-ru-uk.tzf",
  ru: "en-ru-uk.tzf",
  uk: "en-ru-uk.tzf",
};

export const BUNDLED_LANGS = ["he", "en", "ru", "uk"];
