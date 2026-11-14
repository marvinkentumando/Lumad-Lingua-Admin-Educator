export interface AudioCatalogItem {
  path: string;
  label: string;
  category: string;
}

export const MANSAKA_AUDIO_CATALOG: AudioCatalogItem[] = [
  // Greetings & Courtesies
  {
    path: 'audio/dataset/saramat/saramat_1__RUN-2026-0003.wav',
    label: 'Saramat (Thank you)',
    category: 'Greetings',
  },
  {
    path: 'audio/dataset/tabi_kanmo/tabi_kanmo_1__RUN-2026-0003.wav',
    label: 'Tabi kanmo (Excuse me / Respect to you)',
    category: 'Greetings',
  },
  {
    path: 'audio/dataset/tabidak/tabidak_1__RUN-2026-0003.wav',
    label: 'Tabidak (Pardon me / Allow me)',
    category: 'Greetings',
  },
  {
    path: 'audio/dataset/pasaylowak_doon/pasaylowak_doon_1__RUN-2026-0003.wav',
    label: 'Pasaylowak doon (Please forgive me)',
    category: 'Greetings',
  },

  // Family & People
  {
    path: 'audio/dataset/ama/ama_1__RUN-2026-0003.wav',
    label: 'Ama (Father)',
    category: 'Family',
  },
  {
    path: 'audio/dataset/bobay/bobay_1__RUN-2026-0003.wav',
    label: 'Bobay (Female / Woman / Girl)',
    category: 'Family',
  },
  {
    path: 'audio/dataset/usug/usug_1__RUN-2026-0003.wav',
    label: 'Usug (Male / Man / Boy)',
    category: 'Family',
  },
  {
    path: 'audio/dataset/bapa/bapa_1__RUN-2026-0003.wav',
    label: 'Bapa (Uncle)',
    category: 'Family',
  },
  {
    path: 'audio/dataset/babo/babo_1__RUN-2026-0003.wav',
    label: 'Babo (Aunt)',
    category: 'Family',
  },
  {
    path: 'audio/dataset/umpu_na_bobay/umpu_na_bobay_1__RUN-2026-0003.wav',
    label: 'Umpu na bobay (Grandmother)',
    category: 'Family',
  },
  {
    path: 'audio/dataset/umpu_na_usug/umpu_na_usug_1__RUN-2026-0003.wav',
    label: 'Umpu na usug (Grandfather)',
    category: 'Family',
  },

  // Numbers & Counting
  {
    path: 'audio/dataset/duwambuok/duwambuok_1__RUN-2026-0003.wav',
    label: 'Duwa / Duwambuok (Two items)',
    category: 'Numbers',
  },
  {
    path: 'audio/dataset/turo/turo_1__RUN-2026-0003.wav',
    label: 'Turo (Three)',
    category: 'Numbers',
  },
  {
    path: 'audio/dataset/upat/upat_1__RUN-2026-0003.wav',
    label: 'Upat (Four)',
    category: 'Numbers',
  },
  {
    path: 'audio/dataset/unom/unom_1__RUN-2026-0003.wav',
    label: 'Unom (Six)',
    category: 'Numbers',
  },
  {
    path: 'audio/dataset/pito/pito_1__RUN-2026-0003.wav',
    label: 'Pito (Seven)',
    category: 'Numbers',
  },
  {
    path: 'audio/dataset/waro/waro_1__RUN-2026-0003.wav',
    label: 'Waro (Eight)',
    category: 'Numbers',
  },
  {
    path: 'audio/dataset/siyam/siyam_1__RUN-2026-0003.wav',
    label: 'Siyam (Nine)',
    category: 'Numbers',
  },
  {
    path: 'audio/dataset/sampuro/sampuro_1__RUN-2026-0003.wav',
    label: 'Sampuro (Ten)',
    category: 'Numbers',
  },

  // Actions & Verbs
  {
    path: 'audio/dataset/yagabasa/yagabasa_1__RUN-2026-0003.wav',
    label: 'Yagabasa (Reading)',
    category: 'Actions',
  },
  {
    path: 'audio/dataset/yagasurat/yagasurat_1__RUN-2026-0003.wav',
    label: 'Yagasurat (Writing)',
    category: 'Actions',
  },
  {
    path: 'audio/dataset/yagakanta/yagakanta_1__RUN-2026-0003.wav',
    label: 'Yagakanta (Singing)',
    category: 'Actions',
  },
  {
    path: 'audio/dataset/yagasayaw/yagasayaw_1__RUN-2026-0003.wav',
    label: 'Yagasayaw (Dancing)',
    category: 'Actions',
  },
  {
    path: 'audio/dataset/ingkod/ingkod_1__RUN-2026-0003.wav',
    label: 'Ingkod (To sit)',
    category: 'Actions',
  },
  {
    path: 'audio/dataset/yadaragan/yadaragan_1__RUN-2026-0003.wav',
    label: 'Yadaragan (Running)',
    category: 'Actions',
  },
  {
    path: 'audio/dataset/yagasagda/yagasagda_1__RUN-2026-0003.wav',
    label: 'Yagasagda (Advising / Warning)',
    category: 'Actions',
  },

  // Everyday Phrases & Expressions
  {
    path: 'audio/dataset/diin_kaw_padlog/diin_kaw_padlog_1__RUN-2026-0003.wav',
    label: 'Diin kaw padlog? (Where are you going?)',
    category: 'Phrases',
  },
  {
    path: 'audio/dataset/sining_bapa_mo/sining_bapa_mo_1__RUN-2026-0003.wav',
    label: 'Sining bapa mo? (Who is your uncle?)',
    category: 'Phrases',
  },
  {
    path: 'audio/dataset/pangiyakan_ta/pangiyakan_ta_1__RUN-2026-0003.wav',
    label: 'Pangiyakan ta (Let us speak Mansaka)',
    category: 'Phrases',
  },
  {
    path: 'audio/dataset/sining_gadiyaga_kanmo/sining_gadiyaga_kanmo_1__RUN-2026-0003.wav',
    label: 'Sining gadiyaga kanmo? (Who is looking after you?)',
    category: 'Phrases',
  },
  {
    path: 'audio/dataset/wara_ako_akurutuy/wara_ako_akurutuy_1__RUN-2026-0003.wav',
    label: 'Wara ako akurutuy (I did not get tired)',
    category: 'Phrases',
  },
  {
    path: 'audio/dataset/dakura/dakura_1__RUN-2026-0003.wav',
    label: 'Dakura (Big / Great)',
    category: 'Descriptions',
  },
  {
    path: 'audio/dataset/sapi/sapi_1__RUN-2026-0003.wav',
    label: 'Sapi (Cow / Cattle)',
    category: 'Animals',
  },
  {
    path: 'audio/dataset/batad/batad_1__RUN-2026-0003.wav',
    label: 'Batad (Corn / Maize)',
    category: 'Nature',
  },
  {
    path: 'audio/dataset/barangaw/barangaw_1__RUN-2026-0003.wav',
    label: 'Barangaw (Rainbow)',
    category: 'Nature',
  },
];
