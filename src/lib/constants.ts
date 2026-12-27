export const TABS = {
  RINGKASAN: 'RINGKASAN',
  CONFIG: 'CONFIG',
  ADA_DATA: 'ADA DATA - GU + POTONG',
  ND_GU: 'NON DATA - GU',
  ND_POTONG: 'NON DATA - POTONG',
  REVIEW: 'REVIEW & FLAG',
  SKIP: 'DI-SKIP',
  LOG: 'LOG_SYNC',
} as const;

export const BULAN_INDO = [
  'JANUARI',
  'FEBRUARI',
  'MARET',
  'APRIL',
  'MEI',
  'JUNI',
  'JULI',
  'AGUSTUS',
  'SEPTEMBER',
  'OKTOBER',
  'NOVEMBER',
  'DESEMBER',
] as const;

export const JENIS_OPTIONS = [
  'GU PPH 23',
  'GU PPH 21',
  'POTONG 21',
  'POTONG 23 NON PPN',
  'POTONG 23 PPN',
  'NON DATA - GU',
  'NON DATA - POTONG',
  'NON PAJAK',
] as const;

export const TAB_TARGET_OPTIONS = [
  'ADA DATA - GU + POTONG',
  'NON DATA - GU',
  'NON DATA - POTONG',
  'SKIP',
] as const;

export const POLA_BAYAR_OPTIONS = [
  'REIMBURSE_PIC',
  'DIRECT_VENDOR',
  'NON_PAJAK',
] as const;

export const BASIS_OPTIONS = [
  'SUDAH_NET',
  'MASIH_BRUTO',
  'CEK_MANUAL',
] as const;

export const TOGGLE_KEYS = [
  'WRITE_BACK_SUMBER',
  'KIRIM_FLAG_KE_REVIEW',
  'AUTO_REVERSE_POTONG',
  'REQUIRE_PAID_STATUS',
  'REQUIRE_TGL_CAIR',
] as const;

export type ToggleKey = (typeof TOGGLE_KEYS)[number];
