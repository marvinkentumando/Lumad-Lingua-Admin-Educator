export interface AudioCatalogItem {
  path: string;
  label: string;
  category: string;
}

export const MANSAKA_AUDIO_CATALOG: AudioCatalogItem[] = [
  // Greetings
  { path: 'audio/dataset/greetings/maayad_na_allaw.mp3', label: 'Maayad na allaw (Good day)', category: 'Greetings' },
  { path: 'audio/dataset/greetings/maayad_na_aga.mp3', label: 'Maayad na aga (Good morning)', category: 'Greetings' },
  { path: 'audio/dataset/greetings/maayad_na_hapon.mp3', label: 'Maayad na hapon (Good afternoon)', category: 'Greetings' },
  { path: 'audio/dataset/greetings/maayad_na_gabi.mp3', label: 'Maayad na gabi (Good evening)', category: 'Greetings' },
  { path: 'audio/dataset/greetings/kumusta_ka.mp3', label: 'Kumusta ka (How are you?)', category: 'Greetings' },
  { path: 'audio/dataset/greetings/maayad_man.mp3', label: 'Maayad man (I am fine / good too)', category: 'Greetings' },
  { path: 'audio/dataset/greetings/salamat_karaw.mp3', label: 'Salamat karaw (Thank you very much)', category: 'Greetings' },
  { path: 'audio/dataset/greetings/pa_alam.mp3', label: 'Pa alam (Goodbye)', category: 'Greetings' },

  // Numbers & Counting
  { path: 'audio/dataset/numbers/isa.mp3', label: 'Isa (One)', category: 'Numbers' },
  { path: 'audio/dataset/numbers/duwa.mp3', label: 'Duwa (Two)', category: 'Numbers' },
  { path: 'audio/dataset/numbers/tulo.mp3', label: 'Tulo (Three)', category: 'Numbers' },
  { path: 'audio/dataset/numbers/upat.mp3', label: 'Upat (Four)', category: 'Numbers' },
  { path: 'audio/dataset/numbers/lima.mp3', label: 'Lima (Five)', category: 'Numbers' },
  { path: 'audio/dataset/numbers/unom.mp3', label: 'Unom (Six)', category: 'Numbers' },
  { path: 'audio/dataset/numbers/pitu.mp3', label: 'Pitu (Seven)', category: 'Numbers' },
  { path: 'audio/dataset/numbers/walu.mp3', label: 'Walu (Eight)', category: 'Numbers' },
  { path: 'audio/dataset/numbers/siyam.mp3', label: 'Siyam (Nine)', category: 'Numbers' },
  { path: 'audio/dataset/numbers/pulu.mp3', label: 'Pulu (Ten)', category: 'Numbers' },

  // Family & People
  { path: 'audio/dataset/family/ama.mp3', label: 'Ama (Father)', category: 'Family' },
  { path: 'audio/dataset/family/ina.mp3', label: 'Ina (Mother)', category: 'Family' },
  { path: 'audio/dataset/family/suled.mp3', label: 'Suled (Sibling / Brother / Sister)', category: 'Family' },
  { path: 'audio/dataset/family/anak.mp3', label: 'Anak (Child / Offspring)', category: 'Family' },
  { path: 'audio/dataset/family/apo.mp3', label: 'Apo (Grandchild / Grandparent)', category: 'Family' },
  { path: 'audio/dataset/family/asawa.mp3', label: 'Asawa (Spouse / Wife / Husband)', category: 'Family' },
  { path: 'audio/dataset/family/tumandok.mp3', label: 'Tumandok (Indigenous person / Native)', category: 'Family' },

  // Pronouns
  { path: 'audio/dataset/pronouns/ako.mp3', label: 'Ako (I / Me)', category: 'Pronouns' },
  { path: 'audio/dataset/pronouns/ikaw.mp3', label: 'Ikaw (You)', category: 'Pronouns' },
  { path: 'audio/dataset/pronouns/siya.mp3', label: 'Siya (He / She / It)', category: 'Pronouns' },
  { path: 'audio/dataset/pronouns/kami.mp3', label: 'Kami (We - exclusive)', category: 'Pronouns' },
  { path: 'audio/dataset/pronouns/kita.mp3', label: 'Kita (We - inclusive)', category: 'Pronouns' },
  { path: 'audio/dataset/pronouns/kamo.mp3', label: 'Kamo (You - plural)', category: 'Pronouns' },
  { path: 'audio/dataset/pronouns/sila.mp3', label: 'Sila (They)', category: 'Pronouns' },

  // Everyday Verbs & Actions
  { path: 'audio/dataset/verbs/kakan.mp3', label: 'Kakan (To eat)', category: 'Verbs' },
  { path: 'audio/dataset/verbs/inum.mp3', label: 'Inum (To drink)', category: 'Verbs' },
  { path: 'audio/dataset/verbs/panaw.mp3', label: 'Panaw (To walk / Go)', category: 'Verbs' },
  { path: 'audio/dataset/verbs/katulog.mp3', label: 'Katulog (To sleep)', category: 'Verbs' },
  { path: 'audio/dataset/verbs/sulat.mp3', label: 'Sulat (To write)', category: 'Verbs' },
  { path: 'audio/dataset/verbs/basa.mp3', label: 'Basa (To read)', category: 'Verbs' },
  { path: 'audio/dataset/verbs/hagit.mp3', label: 'Hagit (To speak / Talk)', category: 'Verbs' },

  // Nature & Environment
  { path: 'audio/dataset/nature/tubig.mp3', label: 'Tubig / Bawang (Water)', category: 'Nature' },
  { path: 'audio/dataset/nature/langit.mp3', label: 'Langit (Sky)', category: 'Nature' },
  { path: 'audio/dataset/nature/danes.mp3', label: 'Danes (Earth / Ground)', category: 'Nature' },
  { path: 'audio/dataset/nature/kahoy.mp3', label: 'Kahoy (Tree / Wood)', category: 'Nature' },
  { path: 'audio/dataset/nature/binit.mp3', label: 'Binit (Mountain)', category: 'Nature' },
  { path: 'audio/dataset/nature/suba.mp3', label: 'Suba (River)', category: 'Nature' },
];
