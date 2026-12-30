'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  ExternalLink,
  History,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  SkipForward,
  Upload,
  UserCheck,
} from 'lucide-react';
import { BASIS_OPTIONS, JENIS_OPTIONS, POLA_BAYAR_OPTIONS, TAB_TARGET_OPTIONS, ToggleKey } from '@/lib/constants';
import { computeTaxPreview, reverseGross } from '@/lib/logic';
import type { DashboardPayload, ReviewItem } from '@/lib/syncEngine';

type ActiveTab = 'overview' | 'review' | 'skip' | 'masters' | 'namatf' | 'logs';

interface PerubahanNamaTF {
  tab: string;
  baris: number;
  kodeTT: string;
  namaSekarang: string;
  namaBaru: string;
  keterangan: string;
  alasan: 'kosong' | 'beda';
}

interface LewatNamaTF {
  tab: string;
  baris: number;
  kodeTT: string;
  namaSekarang: string;
  sebab: 'tt_kosong' | 'tt_tidak_ada_di_file' | 'tanpa_nama_di_file';
}

interface HasilNamaTF {
  mode: 'preview' | 'apply';
  kodeTtDiFile: number;
  tanpaNamaDiFile: number;
  barisDiperiksa: number;
  sudahCocok: number;
  akanDiubah: number;
  dilewati: number;
  headerBaris: number;
  kolomKodeTT: number;
  kolomKeterangan: number;
  diterapkan?: number;
  perubahan?: PerubahanNamaTF[];
  perubahanDipotong?: boolean;
  lewat?: LewatNamaTF[];
}

const SEBAB_LABEL: Record<LewatNamaTF['sebab'], string> = {
  tt_kosong: 'Kode TT masih kosong di sheet',
  tt_tidak_ada_di_file: 'Kode TT tidak ada di file laporan',
  tanpa_nama_di_file: 'Keterangan di file tidak memuat nama',
};

interface EditDraft {
  namaEkspedisi: string;
  namaTF: string;
  jumlahInput: number;
  tabTarget: string;
  jenis: string;
  selected: boolean;
}

interface MasterRule {
  rowNumber: number;
  kodeCabang: string;
  vendorSumber: string;
  targetVendor: string;
  polaBayar: string;
  namaTFDirect: string;
  tabTarget: string;
  jenis: string;
  basis: string;
  status: string;
  catatan: string;
}

interface MasterPic {
  cab: string;
  pic: string;
  namaTF: string;
  bank: string;
  status: string;
  mulai: string;
  sampai: string;
  catatan: string;
}

function rp(n: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(n || 0);
}

export default function HomePage() {
  const [pin, setPin] = useState<string>('');
  const [pinInput, setPinInput] = useState<string>('');
  const [needPin, setNeedPin] = useState<boolean>(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [processing, setProcessing] = useState<boolean>(false);
  const [resetArmed, setResetArmed] = useState<boolean>(false);
  const [resetting, setResetting] = useState<boolean>(false);

  // Nama TF dari laporan TT bank
  const [ttFile, setTtFile] = useState<File | null>(null);
  const [ttBusy, setTtBusy] = useState<boolean>(false);
  const [ttHasil, setTtHasil] = useState<HasilNamaTF | null>(null);
  const [ttBlankSaja, setTtBlankSaja] = useState<boolean>(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Review drafts
  const [drafts, setDrafts] = useState<Record<number, EditDraft>>({});
  const [reviewSearch, setReviewSearch] = useState<string>('');

  // Masters state
  const [masterRules, setMasterRules] = useState<MasterRule[]>([]);
  const [masterPics, setMasterPics] = useState<MasterPic[]>([]);
  const [masterLoading, setMasterLoading] = useState<boolean>(false);
  const [masterSearch, setMasterSearch] = useState<string>('');
  const [masterFilter, setMasterFilter] = useState<'ALL' | 'REVIEW' | 'SKIP'>('ALL');
  const [newRule, setNewRule] = useState({
    kodeCabang: 'ALL',
    vendorSumber: '',
    targetVendor: '',
    polaBayar: 'REIMBURSE_PIC',
    namaTFDirect: '',
    tabTarget: 'ADA DATA - GU + POTONG',
    jenis: 'POTONG 23 NON PPN',
    basis: 'SUDAH_NET',
    catatan: '',
  });

  const apiFetch = useCallback(
    async (url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers || {});
      const bodyFormData = typeof FormData !== 'undefined' && init?.body instanceof FormData;
      // FormData harus membiarkan browser menyusun Content-Type beserta boundary-nya.
      if (init?.body && !bodyFormData && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      const storedPin = pin || (typeof window !== 'undefined' ? sessionStorage.getItem('pe_pin') || '' : '');
      if (storedPin) headers.set('x-app-pin', storedPin);
      const res = await fetch(url, { ...init, headers, cache: 'no-store' });
      const json = await res.json();
      if (res.status === 401 && json?.code === 'PIN_REQUIRED') {
        setNeedPin(true);
        throw new Error('Masukkan PIN akses aplikasi.');
      }
      if (!res.ok || json.ok === false) {
        throw new Error(json.error || 'Terjadi kesalahan saat menghubungi server.');
      }
      return json;
    },
    [pin]
  );

  const initDrafts = (items: ReviewItem[]) => {
    const next: Record<number, EditDraft> = {};
    items.forEach((it) => {
      next[it.rowNumber] = {
        namaEkspedisi: it.namaEkspedisi,
        namaTF: it.namaTF,
        jumlahInput: it.jumlahInput,
        tabTarget: it.tabTarget,
        jenis: it.jenis,
        selected: false,
      };
    });
    setDrafts(next);
  };

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/dashboard');
      setDashboard(res.data);
      initDrafts(res.data.reviews || []);
      setNeedPin(false);
    } catch (err) {
      setToast({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memuat data.' });
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  const loadMasters = useCallback(async () => {
    setMasterLoading(true);
    try {
      const res = await apiFetch('/api/masters');
      setMasterRules(res.data.rules || []);
      setMasterPics(res.data.pics || []);
    } catch (err) {
      setToast({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memuat Master.' });
    } finally {
      setMasterLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const saved = sessionStorage.getItem('pe_pin') || '';
      if (saved) setPin(saved);
    }
    loadDashboard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (activeTab === 'masters' && masterRules.length === 0 && !needPin) {
      loadMasters();
    }
  }, [activeTab, masterRules.length, loadMasters, needPin]);

  const handleUnlockPin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pinInput.trim();
    if (!cleaned) return;
    sessionStorage.setItem('pe_pin', cleaned);
    setPin(cleaned);
    setNeedPin(false);
    setTimeout(() => {
      loadDashboard();
    }, 50);
  };

  const handleSync = async () => {
    setSyncing(true);
    setToast(null);
    try {
      const res = await apiFetch('/api/sync', { method: 'POST' });
      setDashboard(res.dashboard);
      initDrafts(res.dashboard.reviews || []);
      setToast({ type: 'ok', text: `Sync selesai — ${res.summaryText}` });
    } catch (err) {
      setToast({ type: 'err', text: err instanceof Error ? err.message : 'Sync gagal.' });
    } finally {
      setSyncing(false);
    }
  };

  const handleToggle = async (key: ToggleKey, value: boolean) => {
    try {
      const res = await apiFetch('/api/config', {
        method: 'POST',
        body: JSON.stringify({ key, value }),
      });
      setDashboard(res.dashboard);
      setToast({ type: 'ok', text: `Pengaturan ${key} diperbarui menjadi ${value ? 'YA' : 'TIDAK'}.` });
    } catch (err) {
      setToast({ type: 'err', text: err instanceof Error ? err.message : 'Gagal mengubah config.' });
    }
  };

  const handleReset = async () => {
    setResetting(true);
    setToast(null);
    try {
      const res = await apiFetch('/api/reset', {
        method: 'POST',
        body: JSON.stringify({ includeLog: false }),
      });
      setDashboard(res.dashboard);
      initDrafts(res.dashboard.reviews || []);
      setToast({ type: 'ok', text: `Reset selesai — ${res.summaryText}` });
      setResetArmed(false);
    } catch (err) {
      setToast({ type: 'err', text: err instanceof Error ? err.message : 'Reset data gagal.' });
    } finally {
      setResetting(false);
    }
  };

  const jalankanNamaTf = async (mode: 'preview' | 'apply') => {
    if (!ttFile) {
      setToast({ type: 'err', text: 'Pilih dulu file laporan TT bank.' });
      return;
    }
    setTtBusy(true);
    setToast(null);
    try {
      const fd = new FormData();
      fd.append('file', ttFile);
      fd.append('mode', mode);
      fd.append('isiBlankSaja', ttBlankSaja ? 'true' : 'false');
      const res = (await apiFetch('/api/nama-tf', { method: 'POST', body: fd })) as HasilNamaTF & {
        ok: boolean;
      };
      setTtHasil(res);
      if (mode === 'apply') {
        setToast({
          type: 'ok',
          text: `Nama TF diperbarui — ${res.diterapkan ?? 0} baris diubah, ${res.sudahCocok} sudah sesuai.`,
        });
        await loadDashboard();
      } else {
        setToast({
          type: 'ok',
          text: `Pratinjau siap — ${res.akanDiubah} baris akan diubah dari ${res.barisDiperiksa} baris.`,
        });
      }
    } catch (err) {
      setToast({ type: 'err', text: err instanceof Error ? err.message : 'Proses Nama TF gagal.' });
    } finally {
      setTtBusy(false);
    }
  };

  const updateDraft = (rowNumber: number, patch: Partial<EditDraft>) => {
    setDrafts((prev) => ({
      ...prev,
      [rowNumber]: { ...prev[rowNumber], ...patch },
    }));
  };

  const submitDecisions = async (items: { item: ReviewItem; action: 'APPROVE' | 'SKIP' }[]) => {
    if (!items.length) return;
    setProcessing(true);
    setToast(null);
    try {
      const decisions = items.map(({ item, action }) => {
        const d = drafts[item.rowNumber];
        return {
          rowNumber: item.rowNumber,
          action,
          namaEkspedisi: d?.namaEkspedisi ?? item.namaEkspedisi,
          namaTF: d?.namaTF ?? item.namaTF,
          jumlahInput: d?.jumlahInput ?? item.jumlahInput,
          tabTarget: d?.tabTarget ?? item.tabTarget,
          jenis: d?.jenis ?? item.jenis,
        };
      });
      const res = await apiFetch('/api/review', {
        method: 'POST',
        body: JSON.stringify({ decisions }),
      });
      setDashboard(res.dashboard);
      initDrafts(res.dashboard.reviews || []);
      setToast({ type: 'ok', text: res.summaryText });
    } catch (err) {
      setToast({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memproses review.' });
    } finally {
      setProcessing(false);
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRule.vendorSumber.trim()) return;
    setProcessing(true);
    try {
      const res = await apiFetch('/api/masters', {
        method: 'POST',
        body: JSON.stringify({
          ...newRule,
          targetVendor: newRule.targetVendor.trim() || newRule.vendorSumber.trim(),
        }),
      });
      setMasterRules(res.data.rules || []);
      setMasterPics(res.data.pics || []);
      setNewRule({ ...newRule, vendorSumber: '', targetVendor: '', namaTFDirect: '', catatan: '' });
      setToast({ type: 'ok', text: `Aturan baru ditambahkan ke baris ${res.result.rowNumber} Master Mapping Ekspedisi.` });
    } catch (err) {
      setToast({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan aturan.' });
    } finally {
      setProcessing(false);
    }
  };

  const filteredReviews = useMemo(() => {
    const q = reviewSearch.trim().toLowerCase();
    return (dashboard?.reviews || []).filter((r) => {
      if (!q) return true;
      return [r.idPE, r.cabang, r.vendorSumber, r.namaTF, r.alasanFlag, r.keterangan]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [dashboard, reviewSearch]);

  const selectedReviews = useMemo(
    () => filteredReviews.filter((r) => drafts[r.rowNumber]?.selected),
    [filteredReviews, drafts]
  );

  const filteredMasters = useMemo(() => {
    const q = masterSearch.trim().toLowerCase();
    return masterRules.filter((r) => {
      if (masterFilter === 'REVIEW') {
        const isRev = r.catatan.toUpperCase().includes('NEED TO REVIEW') || r.basis === 'CEK_MANUAL';
        if (!isRev) return false;
      } else if (masterFilter === 'SKIP') {
        if (r.tabTarget !== 'SKIP') return false;
      }
      if (!q) return true;
      return [r.kodeCabang, r.vendorSumber, r.targetVendor, r.namaTFDirect, r.jenis, r.catatan]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [masterRules, masterSearch, masterFilter]);

  if (needPin) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-slate-100">
        <form
          onSubmit={handleUnlockPin}
          className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6 w-full max-w-sm space-y-4"
        >
          <div className="flex items-center gap-2 text-brand-800">
            <Lock className="w-5 h-5" />
            <h1 className="font-bold text-lg">Akses Konversi Pantau Ekspedisi</h1>
          </div>
          <p className="text-sm text-slate-600">
            Masukkan PIN aplikasi (sesuai <code className="bg-slate-100 px-1 rounded">APP_ACCESS_PIN</code> di Vercel).
          </p>
          <input
            type="password"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            placeholder="Masukkan PIN..."
            className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-600"
            autoFocus
          />
          <button
            type="submit"
            className="w-full bg-brand-800 hover:bg-brand-900 text-white font-semibold py-2 rounded-lg text-sm transition"
          >
            Buka Aplikasi
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-14">
      {/* Header */}
      <header className="bg-brand-800 text-white shadow-sm sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight">Pantau Ekspedisi — Live Sync</h1>
            <p className="text-xs text-blue-100">
              Terhubung langsung ke Google Drive (anti-duplikat, tanpa impor/ekspor)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {dashboard?.sourceSpreadsheetUrl && (
              <a
                href={dashboard.sourceSpreadsheetUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs bg-white/10 hover:bg-white/20 px-3 py-2 rounded-lg transition"
              >
                Sheet Sumber <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            {dashboard?.targetSpreadsheetUrl && (
              <a
                href={dashboard.targetSpreadsheetUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs bg-white/10 hover:bg-white/20 px-3 py-2 rounded-lg transition"
              >
                Sheet Konversi <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            <button
              onClick={handleSync}
              disabled={syncing || loading}
              className="inline-flex items-center gap-2 text-sm font-semibold bg-emerald-500 hover:bg-emerald-600 disabled:opacity-60 text-white px-4 py-2 rounded-lg shadow transition"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Menyinkronkan...' : 'Sync Sekarang'}
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex gap-1 overflow-x-auto border-t border-white/10">
          {[
            { id: 'overview', label: 'Ringkasan', icon: Settings2 },
            {
              id: 'review',
              label: `Review & Flag (${dashboard?.counts.pendingReview ?? 0})`,
              icon: AlertTriangle,
            },
            { id: 'skip', label: `Di-Skip (${dashboard?.counts.skipped ?? 0})`, icon: SkipForward },
            { id: 'masters', label: 'Master Mapping', icon: Database },
            { id: 'namatf', label: 'Nama TF', icon: UserCheck },
            { id: 'logs', label: 'Log Sync', icon: History },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as ActiveTab)}
                className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-medium whitespace-nowrap border-b-2 transition ${
                  active
                    ? 'border-emerald-400 text-white'
                    : 'border-transparent text-blue-100/80 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 mt-5 space-y-5">
        {toast && (
          <div
            className={`rounded-xl px-4 py-3 text-sm border flex items-start justify-between gap-3 ${
              toast.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {toast.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span>{toast.text}</span>
            </div>
            <button onClick={() => setToast(null)} className="text-xs font-semibold underline">
              Tutup
            </button>
          </div>
        )}

        {loading && !dashboard ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-slate-500 text-sm">
            Memuat data langsung dari Google Sheets...
          </div>
        ) : (
          <>
            {/* OVERVIEW TAB */}
            {activeTab === 'overview' && dashboard && (
              <div className="space-y-5">
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
                  <KpiCard label="ADA DATA - GU + POTONG" value={String(dashboard.counts.adaData)} sub={rp(dashboard.totals.bayarAda)} />
                  <KpiCard label="NON DATA - GU" value={String(dashboard.counts.ndGu)} sub={rp(dashboard.totals.tfGu)} />
                  <KpiCard label="NON DATA - POTONG" value={String(dashboard.counts.ndPotong)} sub={rp(dashboard.totals.tfPot)} />
                  <KpiCard
                    label="Menunggu Review"
                    value={String(dashboard.counts.pendingReview)}
                    sub="Klik tab Review & Flag"
                    tone={dashboard.counts.pendingReview > 0 ? 'warn' : 'ok'}
                  />
                  <KpiCard label="Grand Total Realisasi" value={rp(dashboard.totals.grandTotal)} sub={`${dashboard.counts.totalFinal} baris final`} tone="brand" />
                </div>

                <div className="grid md:grid-cols-2 gap-4">
                  {/* Rekap Pajak ADA DATA */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                    <h2 className="font-bold text-slate-900 text-sm mb-3">Rekap Pajak (ADA DATA - GU + POTONG)</h2>
                    <div className="space-y-2 text-sm tabular-nums">
                      <div className="flex justify-between py-1.5 border-b border-slate-100">
                        <span className="text-slate-600">Total JUMLAH (Input/Bruto)</span>
                        <span className="font-semibold">{rp(dashboard.totals.jumlahAda)}</span>
                      </div>
                      <div className="flex justify-between py-1.5 border-b border-slate-100">
                        <span className="text-slate-600">Total DPP</span>
                        <span className="font-semibold">{rp(dashboard.totals.dppAda)}</span>
                      </div>
                      <div className="flex justify-between py-1.5 border-b border-slate-100">
                        <span className="text-slate-600">Total PPN (1,1%)</span>
                        <span className="font-semibold text-blue-700">{rp(dashboard.totals.ppnAda)}</span>
                      </div>
                      <div className="flex justify-between py-1.5 border-b border-slate-100">
                        <span className="text-slate-600">Total PPh (2% / 2,5%)</span>
                        <span className="font-semibold text-amber-700">{rp(dashboard.totals.pphAda)}</span>
                      </div>
                      <div className="flex justify-between pt-2 text-base font-bold">
                        <span>Total JUMLAH BAYAR</span>
                        <span className="text-emerald-700">{rp(dashboard.totals.bayarAda)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Live Config Toggles */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                    <div className="flex items-center justify-between mb-3">
                      <h2 className="font-bold text-slate-900 text-sm">Pengaturan Live (Tab CONFIG)</h2>
                      <span className="text-[11px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full">
                        Next ID: PE-{String(dashboard.config.nextIdSeq).padStart(4, '0')}
                      </span>
                    </div>
                    <div className="space-y-2.5">
                      <ToggleRow
                        label="Write-back ID & Status ke file sumber"
                        desc="Matikan (default) saat uji coba; aktifkan jika ingin kolom ID Pantau Ekspedisi ikut terisi."
                        checked={dashboard.config.writeBack}
                        onChange={(v) => handleToggle('WRITE_BACK_SUMBER', v)}
                      />
                      <ToggleRow
                        label="Kirim baris ber-flag ke REVIEW & FLAG"
                        desc="Pisahkan kasus PERLU MAPPING, BEDA NAMA TF, CEK_MANUAL, dan CEK RESI."
                        checked={dashboard.config.flagToReview}
                        onChange={(v) => handleToggle('KIRIM_FLAG_KE_REVIEW', v)}
                      />
                      <ToggleRow
                        label="Auto reverse-calculation SUDAH_NET"
                        desc="Hitung balik nominal bruto dari Total Bersih Klaim agar tidak terpotong pajak ganda."
                        checked={dashboard.config.autoReverse}
                        onChange={(v) => handleToggle('AUTO_REVERSE_POTONG', v)}
                      />
                      <ToggleRow
                        label="Wajib status Verifikasi Finance = Paid"
                        desc="Lewati baris Pending/Rejected ke tab DI-SKIP."
                        checked={dashboard.config.requirePaid}
                        onChange={(v) => handleToggle('REQUIRE_PAID_STATUS', v)}
                      />
                      <ToggleRow
                        label="Wajib ada Tanggal Cair Transfer"
                        desc="Lewati klaim yang belum cair."
                        checked={dashboard.config.requireTglCair}
                        onChange={(v) => handleToggle('REQUIRE_TGL_CAIR', v)}
                      />
                    </div>
                    <div className="mt-4 pt-3 border-t border-slate-100 text-xs text-slate-500">
                      Sync terakhir: <strong>{dashboard.config.lastSyncAt}</strong> — {dashboard.config.lastSyncStatus}
                    </div>
                    <div className="mt-4 pt-3 border-t border-rose-100">
                      <div className="text-xs font-bold text-rose-700 mb-1">Zona Berbahaya</div>
                      <p className="text-[11px] text-slate-500 mb-2 leading-relaxed">
                        Mengosongkan semua baris di tab ADA DATA, NON DATA GU, NON DATA POTONG, REVIEW &amp; FLAG,
                        dan DI-SKIP, lalu mereset nomor ID PE ke 1. Master Mapping, tab CONFIG, dan file sumber
                        tidak disentuh. Setelah reset, jalankan Sync untuk menarik ulang dari awal.
                      </p>
                      {!resetArmed ? (
                        <button
                          onClick={() => setResetArmed(true)}
                          className="text-xs font-semibold px-3 py-2 rounded-lg border border-rose-300 text-rose-700 hover:bg-rose-50"
                        >
                          Reset Semua Data
                        </button>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs text-rose-700 font-semibold">
                            Yakin? Data hasil akan dihapus permanen.
                          </span>
                          <button
                            onClick={handleReset}
                            disabled={resetting}
                            className="text-xs font-semibold px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white"
                          >
                            {resetting ? 'Mereset...' : 'Ya, Reset Sekarang'}
                          </button>
                          <button
                            onClick={() => setResetArmed(false)}
                            disabled={resetting}
                            className="text-xs px-3 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 disabled:opacity-50"
                          >
                            Batal
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* REVIEW & FLAG TAB */}
            {activeTab === 'review' && dashboard && (
              <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-md">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      value={reviewSearch}
                      onChange={(e) => setReviewSearch(e.target.value)}
                      placeholder="Cari cabang, vendor, NAMA TF, alasan flag..."
                      className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => {
                        const allChecked = filteredReviews.length > 0 && filteredReviews.every((r) => drafts[r.rowNumber]?.selected);
                        const next = { ...drafts };
                        filteredReviews.forEach((r) => {
                          if (next[r.rowNumber]) next[r.rowNumber] = { ...next[r.rowNumber], selected: !allChecked };
                        });
                        setDrafts(next);
                      }}
                      className="text-xs px-3 py-2 border border-slate-300 rounded-lg hover:bg-slate-50"
                    >
                      Pilih Semua
                    </button>
                    <button
                      disabled={selectedReviews.length === 0 || processing}
                      onClick={() => submitDecisions(selectedReviews.map((item) => ({ item, action: 'APPROVE' })))}
                      className="text-xs font-semibold px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white"
                    >
                      Approve Terpilih ({selectedReviews.length})
                    </button>
                    <button
                      disabled={selectedReviews.length === 0 || processing}
                      onClick={() => submitDecisions(selectedReviews.map((item) => ({ item, action: 'SKIP' })))}
                      className="text-xs font-semibold px-3.5 py-2 rounded-lg bg-slate-600 hover:bg-slate-700 disabled:opacity-50 text-white"
                    >
                      Skip Terpilih ({selectedReviews.length})
                    </button>
                  </div>
                </div>

                {filteredReviews.length === 0 ? (
                  <div className="p-10 text-center text-sm text-slate-500">
                    Tidak ada baris yang menunggu review. Klik <strong>Sync Sekarang</strong> untuk memindai klaim baru.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="p-3 w-8"></th>
                          <th className="p-3 min-w-[160px]">ID / Cabang / Flag</th>
                          <th className="p-3 min-w-[190px]">Vendor & NAMA TF</th>
                          <th className="p-3 min-w-[200px]">Tab Target & JENIS</th>
                          <th className="p-3 min-w-[175px]">Nominal Input & Preview Pajak</th>
                          <th className="p-3 min-w-[110px] text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredReviews.map((it) => {
                          const d = drafts[it.rowNumber] || {
                            namaEkspedisi: it.namaEkspedisi,
                            namaTF: it.namaTF,
                            jumlahInput: it.jumlahInput,
                            tabTarget: it.tabTarget,
                            jenis: it.jenis,
                            selected: false,
                          };
                          const preview = computeTaxPreview(d.jumlahInput, d.jenis);
                          const diff = preview.jumlahBayar - it.totalBersih;
                          return (
                            <tr key={it.rowNumber} className="align-top hover:bg-slate-50/70">
                              <td className="p-3">
                                <input
                                  type="checkbox"
                                  checked={d.selected}
                                  onChange={(e) => updateDraft(it.rowNumber, { selected: e.target.checked })}
                                />
                              </td>
                              <td className="p-3 space-y-1">
                                <div className="font-bold text-slate-900">{it.idPE} · {it.cabang}</div>
                                <div className="text-slate-500">{it.tanggalTF} · TT: {it.kodeTT || '-'}</div>
                                <div className="flex flex-wrap gap-1 mt-1">
                                  {it.alasanFlag.split('|').map((f, idx) => (
                                    <span
                                      key={idx}
                                      className="inline-block bg-amber-100 text-amber-900 px-1.5 py-0.5 rounded font-medium text-[10px]"
                                    >
                                      {f.trim()}
                                    </span>
                                  ))}
                                </div>
                                {it.fotoUrl && (
                                  <a
                                    href={it.fotoUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 text-blue-600 hover:underline mt-1"
                                  >
                                    Lihat Resi <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </td>
                              <td className="p-3 space-y-1.5">
                                <input
                                  value={d.namaEkspedisi}
                                  onChange={(e) => updateDraft(it.rowNumber, { namaEkspedisi: e.target.value })}
                                  className="w-full border border-slate-300 rounded px-2 py-1 text-xs"
                                  placeholder="Nama Ekspedisi"
                                />
                                <input
                                  value={d.namaTF}
                                  onChange={(e) => updateDraft(it.rowNumber, { namaTF: e.target.value })}
                                  className="w-full border border-slate-300 rounded px-2 py-1 text-xs"
                                  placeholder="NAMA TF"
                                />
                                <div className="flex flex-wrap gap-1">
                                  {it.namaTFKodeTT && (
                                    <button
                                      type="button"
                                      onClick={() => updateDraft(it.rowNumber, { namaTF: it.namaTFKodeTT })}
                                      className="text-[10px] bg-blue-50 text-blue-700 border border-blue-200 px-1.5 py-0.5 rounded"
                                    >
                                      TT: {it.namaTFKodeTT}
                                    </button>
                                  )}
                                  {it.namaTFMaster && (
                                    <button
                                      type="button"
                                      onClick={() => updateDraft(it.rowNumber, { namaTF: it.namaTFMaster })}
                                      className="text-[10px] bg-slate-100 text-slate-700 border border-slate-200 px-1.5 py-0.5 rounded"
                                    >
                                      Master: {it.namaTFMaster}
                                    </button>
                                  )}
                                </div>
                                <div className="text-[10px] text-slate-500 line-clamp-2" title={it.keterangan}>
                                  {it.keterangan}
                                </div>
                              </td>
                              <td className="p-3 space-y-1.5">
                                <select
                                  value={d.tabTarget}
                                  onChange={(e) => updateDraft(it.rowNumber, { tabTarget: e.target.value })}
                                  className="w-full border border-slate-300 rounded px-2 py-1 text-xs bg-white"
                                >
                                  {TAB_TARGET_OPTIONS.map((t) => (
                                    <option key={t} value={t}>{t}</option>
                                  ))}
                                </select>
                                <select
                                  value={d.jenis}
                                  onChange={(e) => updateDraft(it.rowNumber, { jenis: e.target.value })}
                                  className="w-full border border-slate-300 rounded px-2 py-1 text-xs bg-white"
                                >
                                  {JENIS_OPTIONS.map((j) => (
                                    <option key={j} value={j}>{j}</option>
                                  ))}
                                </select>
                                <div className="text-[10px] text-slate-500">Basis master: {it.basisNominal}</div>
                              </td>
                              <td className="p-3 space-y-1 tabular-nums">
                                <div className="text-[10px] text-slate-500">
                                  Total Bersih Klaim: <strong>{rp(it.totalBersih)}</strong>
                                </div>
                                <input
                                  type="number"
                                  value={d.jumlahInput}
                                  onChange={(e) => updateDraft(it.rowNumber, { jumlahInput: parseInt(e.target.value, 10) || 0 })}
                                  className="w-full border border-slate-300 rounded px-2 py-1 text-xs font-semibold"
                                />
                                <div className="flex gap-1">
                                  <button
                                    type="button"
                                    onClick={() => updateDraft(it.rowNumber, { jumlahInput: reverseGross(it.totalBersih, d.jenis) })}
                                    className="text-[10px] bg-indigo-50 text-indigo-700 border border-indigo-200 px-1.5 py-0.5 rounded"
                                  >
                                    Reverse
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => updateDraft(it.rowNumber, { jumlahInput: it.totalBersih })}
                                    className="text-[10px] bg-slate-100 text-slate-700 border border-slate-200 px-1.5 py-0.5 rounded"
                                  >
                                    = Net
                                  </button>
                                </div>
                                <div className="text-[10px] text-slate-600">
                                  DPP {rp(preview.dpp)} · PPh {rp(preview.pph)} · Bayar{' '}
                                  <strong className={diff === 0 ? 'text-emerald-700' : 'text-rose-700'}>
                                    {rp(preview.jumlahBayar)}
                                  </strong>
                                </div>
                              </td>
                              <td className="p-3 text-right space-y-1.5">
                                <button
                                  disabled={processing}
                                  onClick={() => submitDecisions([{ item: it, action: 'APPROVE' }])}
                                  className="w-full bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1.5 rounded font-semibold disabled:opacity-50"
                                >
                                  Approve
                                </button>
                                <button
                                  disabled={processing}
                                  onClick={() => submitDecisions([{ item: it, action: 'SKIP' }])}
                                  className="w-full border border-slate-300 hover:bg-slate-100 text-slate-700 px-2.5 py-1.5 rounded disabled:opacity-50"
                                >
                                  Skip
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* SKIP TAB */}
            {activeTab === 'skip' && dashboard && (
              <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                <div className="p-4 border-b border-slate-200">
                  <h2 className="font-bold text-sm text-slate-900">Baris Di-SKIP (Scan Terakhir — Maks 200 Baris Ditampilkan)</h2>
                  <p className="text-xs text-slate-500">
                    Baris yang belum Paid atau belum ada Tanggal Cair akan otomatis pindah ke tab final saat statusnya diupdate di file sumber.
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="p-3">No</th>
                        <th className="p-3">Tgl Cair</th>
                        <th className="p-3">Cabang</th>
                        <th className="p-3">Vendor</th>
                        <th className="p-3">Kode TT</th>
                        <th className="p-3">Kategori</th>
                        <th className="p-3 text-right">Total Bersih</th>
                        <th className="p-3">Verifikasi</th>
                        <th className="p-3">Alasan Skip</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {dashboard.skips.map((s, idx) => (
                        <tr key={idx}>
                          <td className="p-3 text-slate-500">{s.noSumber}</td>
                          <td className="p-3 text-slate-600">{s.tglCair || '-'}</td>
                          <td className="p-3">{s.cabang}</td>
                          <td className="p-3 font-medium">{s.vendor}</td>
                          <td className="p-3 text-slate-600 tabular-nums">{s.kodeTT || '-'}</td>
                          <td className="p-3 text-slate-600">{s.kategori}</td>
                          <td className="p-3 text-right tabular-nums">{rp(s.totalBersih)}</td>
                          <td className="p-3">{s.verifikasi || '-'}</td>
                          <td className="p-3 text-amber-800">{s.alasan}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* MASTERS TAB */}
            {activeTab === 'masters' && (
              <div className="space-y-4">
                {/* Quick Add Rule Form */}
                <form
                  onSubmit={handleAddRule}
                  className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-3"
                >
                  <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
                    <Plus className="w-4 h-4 text-emerald-600" />
                    Tambah Aturan Baru ke Master Mapping Ekspedisi
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    <input
                      value={newRule.kodeCabang}
                      onChange={(e) => setNewRule({ ...newRule, kodeCabang: e.target.value })}
                      placeholder="Kode Cabang (mis. ALL / Doran JKT)"
                      className="border border-slate-300 rounded-lg px-3 py-2"
                      required
                    />
                    <input
                      value={newRule.vendorSumber}
                      onChange={(e) => setNewRule({ ...newRule, vendorSumber: e.target.value })}
                      placeholder="Nama Vendor di Format Baru Klaim"
                      className="border border-slate-300 rounded-lg px-3 py-2"
                      required
                    />
                    <select
                      value={newRule.polaBayar}
                      onChange={(e) => setNewRule({ ...newRule, polaBayar: e.target.value })}
                      className="border border-slate-300 rounded-lg px-3 py-2 bg-white"
                    >
                      {POLA_BAYAR_OPTIONS.map((p) => <option key={p} value={p}>{p}</option>)}
                    </select>
                    <input
                      value={newRule.namaTFDirect}
                      onChange={(e) => setNewRule({ ...newRule, namaTFDirect: e.target.value })}
                      placeholder="NAMA TF (khusus DIRECT_VENDOR)"
                      className="border border-slate-300 rounded-lg px-3 py-2"
                    />
                    <select
                      value={newRule.tabTarget}
                      onChange={(e) => setNewRule({ ...newRule, tabTarget: e.target.value })}
                      className="border border-slate-300 rounded-lg px-3 py-2 bg-white"
                    >
                      {TAB_TARGET_OPTIONS.map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                    <select
                      value={newRule.jenis}
                      onChange={(e) => setNewRule({ ...newRule, jenis: e.target.value })}
                      className="border border-slate-300 rounded-lg px-3 py-2 bg-white"
                    >
                      {JENIS_OPTIONS.map((j) => <option key={j} value={j}>{j}</option>)}
                    </select>
                    <select
                      value={newRule.basis}
                      onChange={(e) => setNewRule({ ...newRule, basis: e.target.value })}
                      className="border border-slate-300 rounded-lg px-3 py-2 bg-white"
                    >
                      {BASIS_OPTIONS.map((b) => <option key={b} value={b}>{b}</option>)}
                    </select>
                    <input
                      value={newRule.catatan}
                      onChange={(e) => setNewRule({ ...newRule, catatan: e.target.value })}
                      placeholder="Catatan / Aturan Khusus"
                      className="border border-slate-300 rounded-lg px-3 py-2"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={processing}
                    className="bg-brand-800 hover:bg-brand-900 disabled:opacity-50 text-white text-xs font-semibold px-4 py-2 rounded-lg"
                  >
                    Simpan ke Google Sheet Master
                  </button>
                </form>

                {/* Mapping List */}
                <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                  <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="relative flex-1 max-w-sm">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        value={masterSearch}
                        onChange={(e) => setMasterSearch(e.target.value)}
                        placeholder="Cari vendor, cabang, NAMA TF..."
                        className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-xs"
                      />
                    </div>
                    <div className="flex gap-1.5 text-xs">
                      {(['ALL', 'REVIEW', 'SKIP'] as const).map((f) => (
                        <button
                          key={f}
                          onClick={() => setMasterFilter(f)}
                          className={`px-3 py-1.5 rounded-lg border ${
                            masterFilter === f
                              ? 'bg-brand-800 text-white border-brand-800'
                              : 'bg-white text-slate-600 border-slate-300'
                          }`}
                        >
                          {f === 'ALL' ? `Semua (${masterRules.length})` : f === 'REVIEW' ? 'Need Review' : 'SKIP'}
                        </button>
                      ))}
                      <button
                        onClick={loadMasters}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50"
                      >
                        Reload
                      </button>
                    </div>
                  </div>
                  {masterLoading ? (
                    <div className="p-8 text-center text-sm text-slate-500">Memuat Master Mapping...</div>
                  ) : (
                    <div className="overflow-x-auto max-h-[480px]">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-50 text-slate-600 sticky top-0 border-b border-slate-200">
                          <tr>
                            <th className="p-2.5">Cabang</th>
                            <th className="p-2.5">Vendor Klaim</th>
                            <th className="p-2.5">Pola / NAMA TF Direct</th>
                            <th className="p-2.5">JENIS</th>
                            <th className="p-2.5">Basis</th>
                            <th className="p-2.5">Catatan</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredMasters.map((r) => (
                            <tr key={r.rowNumber}>
                              <td className="p-2.5 font-medium">{r.kodeCabang}</td>
                              <td className="p-2.5">{r.vendorSumber}</td>
                              <td className="p-2.5">
                                <div className="text-[10px] text-slate-500">{r.polaBayar}</div>
                                <div>{r.namaTFDirect || '-'}</div>
                              </td>
                              <td className="p-2.5">{r.jenis}</td>
                              <td className="p-2.5">{r.basis}</td>
                              <td className="p-2.5 text-slate-500 max-w-xs">{r.catatan}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Master PIC summary */}
                {masterPics.length > 0 && (
                  <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                    <div className="p-4 border-b border-slate-200 font-bold text-sm text-slate-900">
                      Master PIC Cabang ({masterPics.length})
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                          <tr>
                            <th className="p-2.5">Cabang</th>
                            <th className="p-2.5">Nama PIC</th>
                            <th className="p-2.5">NAMA TF (Rekening)</th>
                            <th className="p-2.5">Status</th>
                            <th className="p-2.5">Catatan</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {masterPics.map((p, idx) => (
                            <tr key={idx}>
                              <td className="p-2.5 font-medium">{p.cab}</td>
                              <td className="p-2.5">{p.pic}</td>
                              <td className="p-2.5 font-semibold text-slate-800">{p.namaTF}</td>
                              <td className="p-2.5">{p.status}</td>
                              <td className="p-2.5 text-slate-500">{p.catatan}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* NAMA TF TAB */}
            {activeTab === 'namatf' && (
              <div className="space-y-4">
                <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 sm:p-5">
                  <div className="flex items-start gap-3">
                    <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600 shrink-0">
                      <UserCheck className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-slate-900">
                        Isi Nama TF dari Laporan TT Bank
                      </div>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        Unggah laporan TT keluar dari bank (.xlsx atau .csv). Nama penerima
                        transfer diambil dari tulisan HURUF KAPITAL di akhir kolom Keterangan,
                        lalu dicocokkan ke tiap baris berdasarkan Kode TT. File harus punya
                        kolom <b>Kode TT</b> dan <b>Keterangan</b>.
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        File laporan TT
                      </label>
                      <input
                        type="file"
                        accept=".xlsx,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                        onChange={(e) => {
                          setTtFile(e.target.files?.[0] || null);
                          setTtHasil(null);
                        }}
                        className="block w-full text-xs text-slate-700 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200 cursor-pointer border border-slate-200 rounded-lg p-1.5"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => jalankanNamaTf('preview')}
                        disabled={ttBusy || !ttFile}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold disabled:opacity-40 hover:bg-slate-800 transition"
                      >
                        <Search className="w-3.5 h-3.5" />
                        {ttBusy ? 'Memproses…' : 'Pratinjau'}
                      </button>
                      <button
                        onClick={() => jalankanNamaTf('apply')}
                        disabled={ttBusy || !ttHasil || (ttHasil?.akanDiubah ?? 0) === 0}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold disabled:opacity-40 hover:bg-emerald-700 transition"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Terapkan
                      </button>
                    </div>
                  </div>

                  <label className="mt-3 flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ttBlankSaja}
                      onChange={(e) => {
                        setTtBlankSaja(e.target.checked);
                        setTtHasil(null);
                      }}
                      className="rounded border-slate-300"
                    />
                    Hanya isi Nama TF yang masih kosong (jangan timpa yang sudah terisi)
                  </label>
                </div>

                {ttHasil && (
                  <>
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                      {[
                        { label: 'Kode TT di file', value: ttHasil.kodeTtDiFile, tone: 'slate' },
                        { label: 'Baris diperiksa', value: ttHasil.barisDiperiksa, tone: 'slate' },
                        { label: 'Sudah sesuai', value: ttHasil.sudahCocok, tone: 'emerald' },
                        {
                          label: ttHasil.mode === 'apply' ? 'Diubah' : 'Akan diubah',
                          value: ttHasil.mode === 'apply' ? ttHasil.diterapkan ?? 0 : ttHasil.akanDiubah,
                          tone: 'amber',
                        },
                      ].map((k) => (
                        <div
                          key={k.label}
                          className="bg-white border border-slate-200 rounded-xl p-3 shadow-sm"
                        >
                          <div className="text-[11px] text-slate-500 font-medium">{k.label}</div>
                          <div
                            className={`text-2xl font-bold mt-0.5 ${
                              k.tone === 'emerald'
                                ? 'text-emerald-600'
                                : k.tone === 'amber'
                                  ? 'text-amber-600'
                                  : 'text-slate-900'
                            }`}
                          >
                            {k.value}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="text-[11px] text-slate-500">
                      Header terbaca di baris {ttHasil.headerBaris} — Kode TT di kolom{' '}
                      {ttHasil.kolomKodeTT}, Keterangan di kolom {ttHasil.kolomKeterangan}.
                      {ttHasil.tanpaNamaDiFile > 0 &&
                        ` ${ttHasil.tanpaNamaDiFile} baris file tidak memuat nama (mutasi internal bank).`}
                    </div>

                    {(ttHasil.perubahan?.length ?? 0) > 0 && (
                      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                        <div className="p-4 border-b border-slate-200 font-bold text-sm text-slate-900">
                          {ttHasil.mode === 'apply' ? 'Yang Sudah Diubah' : 'Yang Akan Diubah'}{' '}
                          ({ttHasil.perubahan?.length})
                          {ttHasil.perubahanDipotong && (
                            <span className="font-normal text-slate-500"> — 500 pertama</span>
                          )}
                        </div>
                        <div className="overflow-x-auto max-h-[28rem]">
                          <table className="w-full text-xs">
                            <thead className="bg-slate-50 sticky top-0">
                              <tr className="text-left text-slate-600">
                                <th className="px-3 py-2 font-semibold">Tab</th>
                                <th className="px-3 py-2 font-semibold">Baris</th>
                                <th className="px-3 py-2 font-semibold">Kode TT</th>
                                <th className="px-3 py-2 font-semibold">Sebelum</th>
                                <th className="px-3 py-2 font-semibold">Sesudah</th>
                                <th className="px-3 py-2 font-semibold">Keterangan Bank</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {ttHasil.perubahan?.map((p, i) => (
                                <tr key={`${p.tab}-${p.baris}-${i}`} className="hover:bg-slate-50">
                                  <td className="px-3 py-2 whitespace-nowrap text-slate-500">
                                    {p.tab.replace(' - GU + POTONG', '').replace('NON DATA - ', 'ND ')}
                                  </td>
                                  <td className="px-3 py-2 text-slate-500">{p.baris}</td>
                                  <td className="px-3 py-2 font-mono text-slate-700">{p.kodeTT}</td>
                                  <td className="px-3 py-2">
                                    {p.namaSekarang ? (
                                      <span className="text-rose-600 line-through">
                                        {p.namaSekarang}
                                      </span>
                                    ) : (
                                      <span className="text-slate-400 italic">kosong</span>
                                    )}
                                  </td>
                                  <td className="px-3 py-2 font-semibold text-emerald-700">
                                    {p.namaBaru}
                                  </td>
                                  <td className="px-3 py-2 text-slate-500 max-w-md truncate" title={p.keterangan}>
                                    {p.keterangan}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {(ttHasil.lewat?.length ?? 0) > 0 && (
                      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                        <div className="p-4 border-b border-slate-200 font-bold text-sm text-slate-900">
                          Dilewati ({ttHasil.dilewati})
                          <span className="font-normal text-slate-500"> — perlu dicek manual</span>
                        </div>
                        <div className="overflow-x-auto max-h-80">
                          <table className="w-full text-xs">
                            <thead className="bg-slate-50 sticky top-0">
                              <tr className="text-left text-slate-600">
                                <th className="px-3 py-2 font-semibold">Tab</th>
                                <th className="px-3 py-2 font-semibold">Baris</th>
                                <th className="px-3 py-2 font-semibold">Kode TT</th>
                                <th className="px-3 py-2 font-semibold">Nama TF Sekarang</th>
                                <th className="px-3 py-2 font-semibold">Sebab</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {ttHasil.lewat?.map((l, i) => (
                                <tr key={`${l.tab}-${l.baris}-${i}`} className="hover:bg-slate-50">
                                  <td className="px-3 py-2 whitespace-nowrap text-slate-500">
                                    {l.tab.replace(' - GU + POTONG', '').replace('NON DATA - ', 'ND ')}
                                  </td>
                                  <td className="px-3 py-2 text-slate-500">{l.baris}</td>
                                  <td className="px-3 py-2 font-mono text-slate-700">
                                    {l.kodeTT || '—'}
                                  </td>
                                  <td className="px-3 py-2 text-slate-700">{l.namaSekarang || '—'}</td>
                                  <td className="px-3 py-2 text-amber-700">{SEBAB_LABEL[l.sebab]}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {ttHasil.akanDiubah === 0 && ttHasil.mode === 'preview' && (
                      <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 text-sm text-emerald-800 flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        Semua Nama TF sudah sesuai dengan laporan bank — tidak ada yang perlu diubah.
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* LOGS TAB */}
            {activeTab === 'logs' && dashboard && (
              <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                <div className="p-4 border-b border-slate-200 font-bold text-sm text-slate-900">
                  15 Riwayat Sinkronisasi Terakhir (LOG_SYNC)
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="p-3">Waktu (WIB)</th>
                        <th className="p-3">Trigger</th>
                        <th className="p-3 text-right">Dipindai</th>
                        <th className="p-3 text-right">ADA</th>
                        <th className="p-3 text-right">GU</th>
                        <th className="p-3 text-right">POT</th>
                        <th className="p-3 text-right">REV</th>
                        <th className="p-3 text-right">DUP</th>
                        <th className="p-3">Status</th>
                        <th className="p-3">Catatan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {dashboard.logs.map((l, idx) => (
                        <tr key={idx}>
                          <td className="p-3 whitespace-nowrap">{l.timestamp}</td>
                          <td className="p-3">{l.trigger}</td>
                          <td className="p-3 text-right">{l.dipindai}</td>
                          <td className="p-3 text-right font-semibold">{l.ada}</td>
                          <td className="p-3 text-right font-semibold">{l.gu}</td>
                          <td className="p-3 text-right font-semibold">{l.pot}</td>
                          <td className="p-3 text-right text-amber-700 font-semibold">{l.rev}</td>
                          <td className="p-3 text-right text-slate-500">{l.dup}</td>
                          <td className="p-3">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                l.status === 'OK'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {l.status}
                            </span>
                          </td>
                          <td className="p-3 text-slate-600">{l.catatan}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  tone = 'default',
}: {
  label: string;
  value: string;
  sub: string;
  tone?: 'default' | 'warn' | 'ok' | 'brand';
}) {
  const styles = {
    default: 'bg-white border-slate-200 text-slate-900',
    warn: 'bg-amber-50 border-amber-200 text-amber-900',
    ok: 'bg-emerald-50 border-emerald-200 text-emerald-900',
    brand: 'bg-brand-800 border-brand-900 text-white',
  };
  return (
    <div className={`border rounded-2xl p-4 shadow-sm ${styles[tone]}`}>
      <div className={`text-[11px] font-medium ${tone === 'brand' ? 'text-blue-100' : 'text-slate-500'}`}>
        {label}
      </div>
      <div className="text-xl sm:text-2xl font-bold mt-1 tabular-nums">{value}</div>
      <div className={`text-[11px] mt-1 tabular-nums ${tone === 'brand' ? 'text-blue-100/90' : 'text-slate-500'}`}>
        {sub}
      </div>
    </div>
  );
}

function ToggleRow({
  label,
  desc,
  checked,
  onChange,
}: {
  label: string;
  desc: string;
  checked: boolean;
  onChange: (val: boolean) => void;
}) {
  return (
    <label className="flex items-start justify-between gap-3 py-1.5 cursor-pointer border-b border-slate-100 last:border-0">
      <div>
        <div className="text-xs font-semibold text-slate-800">{label}</div>
        <div className="text-[11px] text-slate-500">{desc}</div>
      </div>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 accent-emerald-600 shrink-0"
      />
    </label>
  );
}
