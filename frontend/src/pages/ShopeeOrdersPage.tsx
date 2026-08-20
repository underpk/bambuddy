import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronDown,
  CircleAlert,
  ExternalLink,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api, type Archive, type ShopeeColorAlias, type ShopeeMapping, type ShopeeOrder } from '../api/client';
import { Card, CardContent, CardHeader } from '../components/Card';
import { Button } from '../components/Button';
import { useToast } from '../contexts/ToastContext';

const STATUS_STYLES: Record<string, string> = {
  new: 'bg-bambu-green/20 text-bambu-green',
  queued: 'bg-blue-500/20 text-blue-400',
  stock: 'bg-teal-500/20 text-teal-400',
  manual: 'bg-amber-500/20 text-amber-400',
  cancel_requested: 'bg-red-500/20 text-red-400',
  shipped: 'bg-purple-500/20 text-purple-400',
  done: 'bg-gray-500/20 text-gray-400',
};

const ORDER_STATUSES = ['new', 'queued', 'stock', 'manual', 'cancel_requested', 'shipped', 'done'];

function StatusChip({ status }: { status: string }) {
  const { t } = useTranslation();
  return (
    <span
      className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${STATUS_STYLES[status] ?? STATUS_STYLES.done}`}
    >
      {t(`shopee.status.${status}`, status.replace('_', ' '))}
    </span>
  );
}

function daysUntil(iso: string | null): number | null {
  if (!iso) return null;
  return Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);
}

function DeliverBy({ order }: { order: ShopeeOrder }) {
  const days = daysUntil(order.deliver_by);
  if (!order.deliver_by_raw) return <span className="text-bambu-gray">—</span>;
  const urgent = days !== null && days <= 3;
  return (
    <span className={`whitespace-nowrap ${urgent ? 'text-red-400 font-medium' : 'text-bambu-gray-light'}`}>
      {urgent && <CircleAlert className="w-3.5 h-3.5 inline mr-1 -mt-0.5" />}
      {order.deliver_by_raw}
      {days !== null && <span className="text-xs opacity-75"> ({days}d)</span>}
    </span>
  );
}

// ─── Settings panel ───────────────────────────────────────────────────────────

function ShopeeSettingsPanel() {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const { data: settings } = useQuery({ queryKey: ['shopee-settings'], queryFn: () => api.getShopeeSettings() });

  const [form, setForm] = useState<{
    enabled: boolean;
    imap_host: string;
    imap_user: string;
    imap_password: string;
    poll_interval_minutes: number;
    since_days: number;
  } | null>(null);

  const effective = form ?? {
    enabled: settings?.enabled ?? false,
    imap_host: settings?.imap_host ?? 'imap.gmail.com',
    imap_user: settings?.imap_user ?? '',
    imap_password: '',
    poll_interval_minutes: settings?.poll_interval_minutes ?? 5,
    since_days: settings?.since_days ?? 7,
  };

  const saveMutation = useMutation({
    mutationFn: () => api.saveShopeeSettings(effective),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['shopee-settings'] });
      setForm((f) => (f ? { ...f, imap_password: '' } : f));
      showToast(t('shopee.settingsSaved', 'Shopee settings saved'), 'success');
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });

  const set = (patch: Partial<typeof effective>) => setForm({ ...effective, ...patch });

  const inputCls =
    'w-full px-3 py-2 bg-bambu-dark-secondary border border-bambu-dark-tertiary rounded-lg text-white placeholder-bambu-gray focus:outline-none focus:ring-2 focus:ring-bambu-green/50 focus:border-bambu-green transition-colors';

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Settings2 className="w-5 h-5 text-bambu-green" />
          <h3 className="text-white font-semibold">{t('shopee.emailSettings', 'Order email polling')}</h3>
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          <p className="text-bambu-gray text-sm">
            {t(
              'shopee.emailSettingsHint',
              'Bambuddy polls this mailbox for Shopee seller notification emails. For Gmail, create an App Password (Google Account → Security → 2-Step Verification → App passwords) — your normal password will not work.'
            )}
          </p>
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={effective.enabled}
              onChange={(e) => set({ enabled: e.target.checked })}
              className="w-4 h-4 accent-bambu-green"
            />
            <span className="text-white text-sm">{t('shopee.pollingEnabled', 'Automatic polling enabled')}</span>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-bambu-gray text-xs block mb-1">{t('shopee.imapHost', 'IMAP host')}</label>
              <input className={inputCls} value={effective.imap_host} onChange={(e) => set({ imap_host: e.target.value })} />
            </div>
            <div>
              <label className="text-bambu-gray text-xs block mb-1">{t('shopee.imapUser', 'Email address')}</label>
              <input className={inputCls} value={effective.imap_user} onChange={(e) => set({ imap_user: e.target.value })} placeholder="you@gmail.com" />
            </div>
            <div>
              <label className="text-bambu-gray text-xs block mb-1">
                {t('shopee.imapPassword', 'App password')}
                {settings?.password_set && (
                  <span className="text-bambu-green ml-2">{t('shopee.passwordSet', '(set — leave blank to keep)')}</span>
                )}
              </label>
              <input
                type="password"
                className={inputCls}
                value={effective.imap_password}
                onChange={(e) => set({ imap_password: e.target.value })}
                placeholder="xxxx xxxx xxxx xxxx"
                autoComplete="new-password"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-bambu-gray text-xs block mb-1">{t('shopee.pollInterval', 'Interval (min)')}</label>
                <input
                  type="number"
                  min={1}
                  max={1440}
                  className={inputCls}
                  value={effective.poll_interval_minutes}
                  onChange={(e) => set({ poll_interval_minutes: Number(e.target.value) || 5 })}
                />
              </div>
              <div>
                <label className="text-bambu-gray text-xs block mb-1">{t('shopee.sinceDays', 'Look back (days)')}</label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  className={inputCls}
                  value={effective.since_days}
                  onChange={(e) => set({ since_days: Number(e.target.value) || 7 })}
                />
              </div>
            </div>
          </div>
          <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
            {saveMutation.isPending ? t('common.saving') : t('common.save')}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// ─── Loaded spools (live AMS colors) ──────────────────────────────────────────

interface LoadedSpool {
  key: string;
  type: string;
  color: string; // "#RRGGBB", exactly as the AMS reports it
  label: string;
}

function useLoadedSpools(): LoadedSpool[] {
  const { data: printers } = useQuery({ queryKey: ['shopee-printers'], queryFn: () => api.getPrinters() });
  const { data: statuses } = useQuery({
    queryKey: ['shopee-printer-statuses', (printers ?? []).map((p) => p.id).join(',')],
    enabled: !!printers && printers.length > 0,
    queryFn: () => Promise.all((printers ?? []).map((p) => api.getPrinterStatus(p.id).catch(() => null))),
    refetchInterval: 60_000,
  });
  return useMemo(() => {
    // One entry per type+color, listing every printer that has it loaded —
    // deduping to a single printer name hides where else the spool lives.
    const byKey = new Map<string, { type: string; color: string; printers: string[] }>();
    (statuses ?? []).forEach((st, i) => {
      if (!st) return;
      const printerName = printers?.[i]?.name ?? '';
      const trays = [...(st.ams ?? []).flatMap((u) => u.tray ?? []), ...(st.vt_tray ?? [])];
      for (const tr of trays) {
        if (!tr?.tray_type || !tr?.tray_color) continue;
        const hex = `#${tr.tray_color.replace('#', '').slice(0, 6).toUpperCase()}`;
        const key = `${tr.tray_type}|${hex}`;
        const entry = byKey.get(key) ?? { type: tr.tray_type, color: hex, printers: [] };
        if (printerName && !entry.printers.includes(printerName)) entry.printers.push(printerName);
        byKey.set(key, entry);
      }
    });
    return Array.from(byKey.entries()).map(([key, e]) => ({
      key,
      type: e.type,
      color: e.color,
      label: `${e.type} ${e.color} — ${e.printers.join(', ')}`,
    }));
  }, [statuses, printers]);
}

function SpoolPicker({
  spools,
  onPick,
  placeholder,
}: {
  spools: LoadedSpool[];
  onPick: (spool: LoadedSpool) => void;
  placeholder: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <div
      className="relative flex-1 min-w-40"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-2 bg-bambu-dark-secondary border border-bambu-dark-tertiary rounded-lg text-bambu-gray text-sm text-left flex items-center justify-between gap-2 focus:outline-none focus:ring-2 focus:ring-bambu-green/50 focus:border-bambu-green transition-colors"
      >
        <span className="truncate">{placeholder}</span>
        <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <ul className="absolute z-20 mt-1 w-full max-h-64 overflow-y-auto bg-bambu-dark-secondary border border-bambu-dark-tertiary rounded-lg shadow-xl">
          {spools.length === 0 && (
            <li className="px-3 py-2 text-bambu-gray text-sm">{t('shopee.noSpoolsLoaded', 'No spools loaded')}</li>
          )}
          {spools.map((s) => (
            <li key={s.key}>
              <button
                type="button"
                className="w-full px-3 py-2 flex items-center gap-2.5 text-sm text-white hover:bg-bambu-dark-tertiary text-left"
                onClick={() => {
                  onPick(s);
                  setOpen(false);
                }}
              >
                <span
                  className="w-4 h-4 rounded-full border border-white/30 shrink-0"
                  style={{ backgroundColor: s.color }}
                />
                <span className="truncate">{s.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ─── Color aliases panel ──────────────────────────────────────────────────────

function ShopeeColorAliasPanel() {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const spools = useLoadedSpools();

  const { data: aliases } = useQuery({ queryKey: ['shopee-color-aliases'], queryFn: () => api.getShopeeColorAliases() });

  const [alias, setAlias] = useState('');
  const [color, setColor] = useState('#000000');
  const [colorName, setColorName] = useState('');

  const createMutation = useMutation({
    mutationFn: () =>
      api.createShopeeColorAlias({ alias: alias.trim(), color, color_name: colorName.trim() || null }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['shopee-color-aliases'] });
      setAlias('');
      setColorName('');
      showToast(t('shopee.aliasAdded', 'Color alias added'), 'success');
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteShopeeColorAlias(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['shopee-color-aliases'] }),
    onError: (e: Error) => showToast(e.message, 'error'),
  });

  const inputCls =
    'w-full px-3 py-2 bg-bambu-dark-secondary border border-bambu-dark-tertiary rounded-lg text-white placeholder-bambu-gray focus:outline-none focus:ring-2 focus:ring-bambu-green/50 focus:border-bambu-green transition-colors';

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Palette className="w-5 h-5 text-bambu-green" />
          <h3 className="text-white font-semibold">{t('shopee.colorAliases', 'Color names → AMS colors')}</h3>
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          <p className="text-bambu-gray text-sm">
            {t(
              'shopee.colorAliasesHint',
              'Teach Bambuddy your listing color names. When a mapping uses "color from variation", the color name in the order (e.g. ดำ) resolves to the exact AMS color here — pick it from a loaded spool so the hex matches perfectly.'
            )}
          </p>

          {aliases && aliases.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {aliases.map((a: ShopeeColorAlias) => (
                <span
                  key={a.id}
                  className="inline-flex items-center gap-2 bg-bambu-dark-secondary rounded-lg pl-3 pr-1 py-1.5 text-sm text-white"
                >
                  <span className="w-3.5 h-3.5 rounded-full border border-white/30 inline-block" style={{ backgroundColor: a.color }} />
                  “{a.alias}”
                  {a.color_name && <span className="text-bambu-gray text-xs">{a.color_name}</span>}
                  <span className="text-bambu-gray text-xs">{a.color}</span>
                  <Button variant="ghost" size="sm" onClick={() => deleteMutation.mutate(a.id)}>
                    <Trash2 className="w-3.5 h-3.5 text-red-400" />
                  </Button>
                </span>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              className={inputCls}
              value={alias}
              onChange={(e) => setAlias(e.target.value)}
              placeholder={t('shopee.aliasName', 'Color name in orders… (e.g. ดำ)')}
            />
            <SpoolPicker
              spools={spools}
              placeholder={t('shopee.pickLoadedSpool', 'Pick from loaded spools…')}
              onPick={(s) => setColor(s.color)}
            />
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value.toUpperCase())}
                className="w-9 h-9 rounded cursor-pointer bg-transparent border border-bambu-dark-tertiary"
              />
              <span className="text-bambu-gray text-xs">{color}</span>
              <input
                className={`${inputCls} flex-1`}
                value={colorName}
                onChange={(e) => setColorName(e.target.value)}
                placeholder={t('shopee.colorDisplayName', 'Display name (optional, e.g. Black)')}
              />
            </div>
            <div>
              <Button
                size="sm"
                disabled={!alias.trim() || createMutation.isPending}
                onClick={() => createMutation.mutate()}
                className="flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                {t('shopee.addAlias', 'Add alias')}
              </Button>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ─── Smart mapping draft ──────────────────────────────────────────────────────

export interface MappingDraft {
  matchName: string;
  matchVariation: string;
  sourceKey: string;
  filamentType: string;
  colorMode: 'none' | 'fixed' | 'variation';
  filamentColor: string;
  colorName: string;
  targetModel: string;
}

// Keep latin alphanumerics and Thai characters; drop separators so
// "SLW-30" and "SLW30_X2D" normalize to comparable strings.
const normalizeToken = (s: string) => s.toLowerCase().replace(/[^a-z0-9฀-๿]+/g, '');

/** Guess a mapping from an unmapped order item: trim the product name's
 * compatibility boilerplate, split the color off the variation, and pick the
 * archive whose filename best matches the variation/model tokens. The result
 * prefills the mapping form — the user reviews and presses Add. */
function draftMappingFromItem(
  item: ShopeeOrder['items'][number],
  aliases: ShopeeColorAlias[],
  archives: Archive[]
): MappingDraft {
  // "Anemone Guard สำหรับเครื่อง Jebao SLW-5 / ..." → "Anemone Guard"
  let matchName = item.name;
  for (const tok of [' สำหรับ', ' for ', ' For ', ' FOR ']) {
    const i = matchName.indexOf(tok);
    if (i > 2) {
      matchName = matchName.slice(0, i);
      break;
    }
  }
  matchName = matchName.trim();

  // Variation format is "model,color" — strip the color segment
  let matchVariation = (item.variation ?? '').trim();
  let hadColor = false;
  if (matchVariation.includes(',')) {
    const idx = matchVariation.lastIndexOf(',');
    matchVariation = matchVariation.slice(0, idx).trim();
    hadColor = true;
  }
  // Single-token models keep the trailing comma so "SLW-3," can never also
  // match "SLW-30 …" variants
  if (matchVariation && !/\s/.test(matchVariation) && (item.variation ?? '').includes(`${matchVariation},`)) {
    matchVariation = `${matchVariation},`;
  }

  // Rank archives by filename token overlap with the variation (strong
  // signal) and product name (weak signal); newest wins ties.
  const variationTokens = matchVariation
    .split(/[\s,]+/)
    .map(normalizeToken)
    .filter((x) => x.length >= 2);
  const nameTokens = matchName
    .split(/\s+/)
    .map(normalizeToken)
    .filter((x) => x.length >= 3);
  const nv = normalizeToken(matchVariation);
  let best: Archive | null = null;
  let bestScore = 0;
  for (const a of archives) {
    const nf = normalizeToken(a.filename);
    let score = 0;
    if (nv && nf.includes(nv)) score += 4;
    for (const tok of variationTokens) if (nf.includes(tok)) score += 2;
    for (const tok of nameTokens) if (nf.includes(tok)) score += 1;
    if (score === 0) continue;
    // Ties: prefer the shorter filename (fewer unmatched extras, e.g.
    // "Universal_v2" over "Universal_v2 + SLW-5"), then the newest archive
    const bestLen = best ? normalizeToken(best.filename).length : Infinity;
    if (
      score > bestScore ||
      (score === bestScore && best !== null && (nf.length < bestLen || (nf.length === bestLen && a.id > best.id)))
    ) {
      best = a;
      bestScore = score;
    }
  }

  const black = aliases.find((a) => ['black', 'ดำ'].includes(a.alias.toLowerCase()));
  const suggested = bestScore > 0 ? best : null;
  return {
    matchName,
    matchVariation,
    sourceKey: suggested ? `arc:${suggested.id}` : '',
    filamentType: suggested?.filament_type ?? '',
    colorMode: hadColor && suggested?.filament_type ? 'variation' : 'none',
    filamentColor: black?.color ?? '#000000',
    colorName: black ? (black.color_name ?? black.alias) : '',
    targetModel: suggested?.sliced_for_model ?? '',
  };
}

// ─── Mappings panel ───────────────────────────────────────────────────────────

function ShopeeMappingsPanel({
  draft,
  onDraftApplied,
}: {
  draft?: MappingDraft | null;
  onDraftApplied?: () => void;
}) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const { data: mappings } = useQuery({ queryKey: ['shopee-mappings'], queryFn: () => api.getShopeeMappings() });
  const { data: libraryFiles } = useQuery({
    queryKey: ['shopee-library-files'],
    queryFn: () => api.getLibraryFiles(null, true, undefined, undefined, true),
  });
  const { data: archives } = useQuery({
    queryKey: ['shopee-archives'],
    queryFn: () => api.getArchives(),
  });
  const { data: printers } = useQuery({
    queryKey: ['shopee-printers'],
    queryFn: () => api.getPrinters(),
  });

  const printableFiles = useMemo(
    () => (libraryFiles ?? []).filter((f) => /\.(3mf|gcode)(\.|$)/i.test(f.filename)),
    [libraryFiles]
  );
  const archiveList = useMemo(() => archives ?? [], [archives]);

  const [matchName, setMatchName] = useState('');
  const [matchVariation, setMatchVariation] = useState('');
  const [sourceKey, setSourceKey] = useState('');
  const [copies, setCopies] = useState(1);
  const [autoQueue, setAutoQueue] = useState(true);
  const [filamentType, setFilamentType] = useState('');
  const [filamentColor, setFilamentColor] = useState('#000000');
  // none = type only (no color gate — for single-color / color-agnostic items)
  // fixed = always this exact color; variation = resolve per order via color
  // aliases, with filamentColor as the fallback when no alias matches
  const [colorMode, setColorMode] = useState<'none' | 'fixed' | 'variation'>('none');
  const [colorName, setColorName] = useState('');
  const [targetPrinterId, setTargetPrinterId] = useState<number | null>(null);
  const [targetModel, setTargetModel] = useState('');
  const [autoStart, setAutoStart] = useState(false);
  const spools = useLoadedSpools();

  const printerModels = useMemo(
    () => Array.from(new Set((printers ?? []).map((p) => p.model).filter((m): m is string => !!m))).sort(),
    [printers]
  );

  const [editingId, setEditingId] = useState<number | null>(null);

  const noPrint = sourceKey === 'none';

  const resetForm = () => {
    setEditingId(null);
    setMatchName('');
    setMatchVariation('');
    setSourceKey('');
    setCopies(1);
    setAutoQueue(true);
    setFilamentType('');
    setFilamentColor('#000000');
    setColorMode('none');
    setColorName('');
    setTargetPrinterId(null);
    setTargetModel('');
    setAutoStart(false);
  };

  // Apply a smart draft coming from an order item's "Map" button
  useEffect(() => {
    if (!draft) return;
    setEditingId(null);
    setMatchName(draft.matchName);
    setMatchVariation(draft.matchVariation);
    setSourceKey(draft.sourceKey);
    setCopies(1);
    setAutoQueue(true);
    setFilamentType(draft.filamentType);
    setColorMode(draft.colorMode);
    setFilamentColor(draft.filamentColor);
    setColorName(draft.colorName);
    setTargetModel(draft.targetModel);
    setAutoStart(false);
    onDraftApplied?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  const startEdit = (m: ShopeeMapping) => {
    setEditingId(m.id);
    setMatchName(m.match_name);
    setMatchVariation(m.match_variation ?? '');
    setSourceKey(m.library_file_id != null ? `lib:${m.library_file_id}` : m.archive_id != null ? `arc:${m.archive_id}` : 'none');
    setCopies(m.copies_per_unit);
    setAutoQueue(m.auto_queue);
    setFilamentType(m.filament_type ?? '');
    setColorMode(m.color_from_variation ? 'variation' : m.filament_color ? 'fixed' : 'none');
    setFilamentColor(m.filament_color ?? '#000000');
    setColorName(m.filament_color_name ?? '');
    setTargetPrinterId(m.target_printer_id);
    setTargetModel(m.target_model ?? '');
    setAutoStart(m.auto_start);
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const [kind, idStr] = sourceKey.split(':');
      const payload = {
        match_name: matchName.trim(),
        match_variation: matchVariation.trim() || null,
        library_file_id: kind === 'lib' ? Number(idStr) : null,
        archive_id: kind === 'arc' ? Number(idStr) : null,
        copies_per_unit: noPrint ? 1 : copies,
        auto_queue: noPrint ? false : autoQueue,
        filament_type: noPrint ? null : filamentType || null,
        filament_color: !noPrint && filamentType && colorMode !== 'none' ? filamentColor : null,
        filament_color_name: !noPrint && filamentType && colorMode !== 'none' ? colorName.trim() || null : null,
        color_from_variation: !noPrint && !!filamentType && colorMode === 'variation',
        target_printer_id: noPrint ? null : targetPrinterId,
        target_model: noPrint || targetPrinterId != null ? null : targetModel || null,
        auto_start: !noPrint && autoStart && (targetPrinterId != null || !!targetModel),
      };
      return editingId != null ? api.updateShopeeMapping(editingId, payload) : api.createShopeeMapping(payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['shopee-mappings'] });
      const wasEdit = editingId != null;
      resetForm();
      showToast(wasEdit ? t('shopee.mappingSaved', 'Mapping updated') : t('shopee.mappingAdded', 'Mapping added'), 'success');
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteShopeeMapping(id),
    onSuccess: (_r, id) => {
      queryClient.invalidateQueries({ queryKey: ['shopee-mappings'] });
      if (editingId === id) resetForm();
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });

  const inputCls =
    'w-full px-3 py-2 bg-bambu-dark-secondary border border-bambu-dark-tertiary rounded-lg text-white placeholder-bambu-gray focus:outline-none focus:ring-2 focus:ring-bambu-green/50 focus:border-bambu-green transition-colors';

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <ShoppingBag className="w-5 h-5 text-bambu-green" />
          <h3 className="text-white font-semibold">{t('shopee.mappings', 'Product → print file mappings')}</h3>
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          <p className="text-bambu-gray text-sm">
            {t(
              'shopee.mappingsHint',
              'When an incoming order item contains the product text (and variation, if set), the linked library file is queued automatically — jobs are created with manual start, so nothing prints unattended.'
            )}
          </p>

          {mappings && mappings.length > 0 ? (
            <div className="border border-bambu-dark-tertiary rounded-lg divide-y divide-bambu-dark-tertiary/60 overflow-hidden">
              {mappings.map((m: ShopeeMapping) => (
                <div
                  key={m.id}
                  className={`flex items-center gap-3 px-4 py-3 transition-colors ${
                    editingId === m.id ? 'bg-bambu-green/10' : 'bg-bambu-dark-secondary/40 hover:bg-bambu-dark-secondary'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-white text-sm font-medium truncate">
                      {m.match_name}
                      {m.match_variation && (
                        <span className="ml-2 text-xs font-normal text-bambu-gray-light bg-bambu-dark-tertiary rounded px-1.5 py-0.5">
                          {m.match_variation}
                        </span>
                      )}
                    </p>
                    <p className="text-bambu-gray text-xs truncate flex items-center gap-1.5 flex-wrap mt-1">
                      {m.library_file_id == null && m.archive_id == null ? (
                        <span className="text-teal-400">{t('shopee.noPrintNeeded', 'no print needed — ships from stock')}</span>
                      ) : (
                        <span>
                          → {m.source_name ?? `#${m.library_file_id ?? m.archive_id}`} ×{m.copies_per_unit}
                        </span>
                      )}
                      {m.filament_type && (
                        <span className="inline-flex items-center gap-1 bg-bambu-dark-tertiary rounded px-1.5 py-0.5">
                          {m.filament_color && (
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-white/30 inline-block"
                              style={{ backgroundColor: m.filament_color }}
                            />
                          )}
                          {m.filament_type}
                          {m.color_from_variation
                            ? ` · ${t('shopee.colorFromVariationChip', 'color from variation')}`
                            : m.filament_color_name
                              ? ` ${m.filament_color_name}`
                              : ''}
                        </span>
                      )}
                      {m.target_printer_id != null && (
                        <span>· {printers?.find((p) => p.id === m.target_printer_id)?.name ?? `Printer #${m.target_printer_id}`}</span>
                      )}
                      {m.target_model && <span>· {m.target_model}</span>}
                      {(m.library_file_id != null || m.archive_id != null) && (
                        <span>
                          {m.auto_queue
                            ? m.auto_start
                              ? `· ${t('shopee.autoStartOn', 'auto-start')}`
                              : `· ${t('shopee.autoQueueOn', 'auto-queue')}`
                            : `· ${t('shopee.autoQueueOff', 'annotate only')}`}
                        </span>
                      )}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => (editingId === m.id ? resetForm() : startEdit(m))}
                    title={t('common.edit', 'Edit')}
                  >
                    <Pencil className={`w-4 h-4 ${editingId === m.id ? 'text-bambu-green' : 'text-bambu-gray-light'}`} />
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => deleteMutation.mutate(m.id)} title={t('common.delete', 'Delete')}>
                    <Trash2 className="w-4 h-4 text-red-400" />
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-bambu-gray text-sm border border-dashed border-bambu-dark-tertiary rounded-lg px-4 py-6 text-center">
              {t('shopee.noMappings', 'No mappings yet — add one below to start auto-queueing orders.')}
            </p>
          )}

          <div
            id="shopee-mapping-form"
            className={`rounded-lg border p-4 space-y-4 transition-colors ${
              editingId != null ? 'border-bambu-green/60 bg-bambu-green/5' : 'border-bambu-dark-tertiary'
            }`}
          >
            <div className="flex items-center gap-2 text-sm font-medium text-white">
              {editingId != null ? (
                <>
                  <Pencil className="w-4 h-4 text-bambu-green" />
                  {t('shopee.editMapping', 'Edit mapping')}
                  <span className="text-bambu-gray font-normal truncate">— {matchName}</span>
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4 text-bambu-green" />
                  {t('shopee.addMapping', 'Add mapping')}
                </>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-bambu-gray text-xs block mb-1">{t('shopee.matchNameLabel', 'Product name contains')}</label>
                <input
                  className={inputCls}
                  value={matchName}
                  onChange={(e) => setMatchName(e.target.value)}
                  placeholder={t('shopee.matchName', 'e.g. Melodrip Tray')}
                />
              </div>
              <div>
                <label className="text-bambu-gray text-xs block mb-1">
                  {t('shopee.matchVariationLabel', 'Variation contains (optional)')}
                </label>
                <input
                  className={inputCls}
                  value={matchVariation}
                  onChange={(e) => setMatchVariation(e.target.value)}
                  placeholder={t('shopee.matchVariation', 'e.g. SLW-30 — one mapping per model')}
                />
              </div>
              <div>
                <label className="text-bambu-gray text-xs block mb-1">{t('shopee.printFileLabel', 'Print file')}</label>
                <select className={inputCls} value={sourceKey} onChange={(e) => setSourceKey(e.target.value)}>
                  <option value="">{t('shopee.pickFile', 'Choose print file…')}</option>
                  <option value="none">{t('shopee.noPrintOption', '🚫 No print needed (stock item)')}</option>
                  {archiveList.length > 0 && (
                    <optgroup label={t('shopee.archives', 'Print archives')}>
                      {archiveList.map((a) => (
                        <option key={`arc-${a.id}`} value={`arc:${a.id}`}>
                          {a.filename}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {printableFiles.length > 0 && (
                    <optgroup label={t('shopee.libraryFiles', 'Library files')}>
                      {printableFiles.map((f) => (
                        <option key={`lib-${f.id}`} value={`lib:${f.id}`}>
                          {f.filename}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>
              <div className={`flex items-end gap-4 ${noPrint ? 'hidden' : ''}`}>
                <div>
                  <label className="text-bambu-gray text-xs block mb-1" title={t('shopee.copiesHint', 'Print jobs per ordered unit — the order quantity is multiplied automatically')}>
                    {t('shopee.copies', 'Copies/unit')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    className={`${inputCls} w-24`}
                    value={copies}
                    onChange={(e) => setCopies(Math.max(1, Number(e.target.value) || 1))}
                  />
                </div>
                <label className="flex items-center gap-2 cursor-pointer pb-2.5">
                  <input type="checkbox" checked={autoQueue} onChange={(e) => setAutoQueue(e.target.checked)} className="w-4 h-4 accent-bambu-green" />
                  <span className="text-white text-sm">{t('shopee.autoQueue', 'Auto-queue')}</span>
                </label>
              </div>
            </div>

            <div className={`grid grid-cols-1 sm:grid-cols-2 gap-3 ${noPrint ? 'hidden' : ''}`}>
              <div>
                <label className="text-bambu-gray text-xs block mb-1">{t('shopee.filamentLabel', 'Filament & color')}</label>
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <select className={inputCls} value={filamentType} onChange={(e) => setFilamentType(e.target.value)}>
                      <option value="">{t('shopee.anyFilament', 'Any / from file')}</option>
                      {['PLA', 'PETG', 'ABS', 'ASA', 'TPU', 'PC', 'PA', 'PLA-CF', 'PETG-CF', 'PA-CF'].map((ft) => (
                        <option key={ft} value={ft}>
                          {ft}
                        </option>
                      ))}
                    </select>
                    {filamentType && (
                      <select
                        className={inputCls}
                        value={colorMode}
                        onChange={(e) => setColorMode(e.target.value as 'none' | 'fixed' | 'variation')}
                      >
                        <option value="none">{t('shopee.colorModeNone', 'Color: any')}</option>
                        <option value="fixed">{t('shopee.colorModeFixed', 'Color: fixed')}</option>
                        <option value="variation">{t('shopee.colorModeVariation', 'Color: from variation name')}</option>
                      </select>
                    )}
                  </div>
                  {filamentType && colorMode !== 'none' && (
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-bambu-gray text-xs whitespace-nowrap">
                        {colorMode === 'variation'
                          ? t('shopee.fallbackColor', 'Fallback color:')
                          : t('shopee.exactColor', 'Exact color:')}
                      </span>
                      <input
                        type="color"
                        value={filamentColor}
                        onChange={(e) => setFilamentColor(e.target.value.toUpperCase())}
                        className="w-9 h-9 rounded cursor-pointer bg-transparent border border-bambu-dark-tertiary"
                      />
                      <input
                        className={`${inputCls} w-28`}
                        value={colorName}
                        onChange={(e) => setColorName(e.target.value)}
                        placeholder={t('shopee.colorName', 'name (Black)')}
                      />
                      <SpoolPicker
                        spools={spools.filter((s) => !filamentType || s.type.toUpperCase() === filamentType.toUpperCase())}
                        placeholder={t('shopee.pickLoadedSpool', 'Pick from loaded spools…')}
                        onPick={(s) => setFilamentColor(s.color)}
                      />
                      {colorMode === 'variation' && (
                        <span className="text-bambu-gray text-xs w-full">
                          {t(
                            'shopee.variationColorHint',
                            'Order color name resolves via your color aliases; unknown names use the fallback color.'
                          )}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
              <div>
                <label className="text-bambu-gray text-xs block mb-1">{t('shopee.printerLabel', 'Printer assignment')}</label>
                <div className="flex items-center gap-3">
                  <select
                    className={inputCls}
                    value={targetPrinterId != null ? `printer:${targetPrinterId}` : targetModel ? `model:${targetModel}` : ''}
                    onChange={(e) => {
                      const value = e.target.value;
                      if (value.startsWith('printer:')) {
                        setTargetPrinterId(Number(value.slice('printer:'.length)));
                        setTargetModel('');
                      } else if (value.startsWith('model:')) {
                        setTargetPrinterId(null);
                        setTargetModel(value.slice('model:'.length));
                      } else {
                        setTargetPrinterId(null);
                        setTargetModel('');
                        setAutoStart(false);
                      }
                    }}
                  >
                    <option value="">{t('shopee.anyPrinter', 'Assign manually')}</option>
                    <optgroup label={t('shopee.anyMachineType', 'Any machine of this type')}>
                      {printerModels.map((pm) => (
                        <option key={pm} value={`model:${pm}`}>
                          {t('shopee.anyIdleModel', { defaultValue: 'any idle {{model}}', model: pm })}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label={t('shopee.specificMachine', 'Specific machine')}>
                      {(printers ?? []).map((p) => (
                        <option key={p.id} value={`printer:${p.id}`}>
                          {p.name}{p.model ? ` (${p.model})` : ''}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                  <label
                    className={`flex items-center gap-1.5 whitespace-nowrap ${targetModel || targetPrinterId != null ? 'cursor-pointer' : 'opacity-40'}`}
                    title={t('shopee.autoStartHint', 'Job starts by itself on the selected printer, or a free printer of the selected type (plate-clear setting still applies)')}
                  >
                    <input
                      type="checkbox"
                      checked={autoStart}
                      disabled={!targetModel && targetPrinterId == null}
                      onChange={(e) => setAutoStart(e.target.checked)}
                      className="w-4 h-4 accent-bambu-green"
                    />
                    <span className="text-bambu-gray text-xs">{t('shopee.autoStart', 'auto-start')}</span>
                  </label>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                size="sm"
                disabled={!matchName.trim() || !sourceKey || saveMutation.isPending}
                onClick={() => saveMutation.mutate()}
                className="flex items-center gap-2"
              >
                {editingId != null ? (
                  t('common.save', 'Save changes')
                ) : (
                  <>
                    <Plus className="w-4 h-4" />
                    {t('shopee.addMapping', 'Add mapping')}
                  </>
                )}
              </Button>
              {editingId != null && (
                <Button variant="secondary" size="sm" onClick={resetForm}>
                  {t('common.cancel', 'Cancel')}
                </Button>
              )}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

export function ShopeeOrdersPage() {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  // Default view shows only orders that need production attention; stock /
  // shipped / done / cancelled stay hidden unless explicitly selected.
  const TO_PRINT_STATUSES = ['new', 'queued', 'manual'];
  const [statusFilter, setStatusFilter] = useState<string>('to_print');
  const [search, setSearch] = useState('');
  const [showConfig, setShowConfig] = useState(false);

  const serverFilter = statusFilter === 'to_print' || statusFilter === '' ? undefined : statusFilter;
  const { data: orders, isLoading } = useQuery({
    queryKey: ['shopee-orders', serverFilter ?? 'all'],
    queryFn: () => api.getShopeeOrders(serverFilter),
    refetchInterval: 60_000,
  });

  // Data for the per-item "Map" button's smart mapping draft (cache is
  // shared with the Configure panels)
  const { data: aliases } = useQuery({ queryKey: ['shopee-color-aliases'], queryFn: () => api.getShopeeColorAliases() });
  const { data: archives } = useQuery({ queryKey: ['shopee-archives'], queryFn: () => api.getArchives() });
  const [mappingDraft, setMappingDraft] = useState<MappingDraft | null>(null);

  const startMappingDraft = (item: ShopeeOrder['items'][number]) => {
    setMappingDraft(draftMappingFromItem(item, aliases ?? [], archives ?? []));
    setShowConfig(true);
    setTimeout(
      () => document.getElementById('shopee-mapping-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
      150
    );
  };

  const searchLower = search.trim().toLowerCase();
  const visibleOrders = (orders ?? [])
    .filter((o) => statusFilter !== 'to_print' || TO_PRINT_STATUSES.includes(o.status))
    .filter(
      (o) =>
        !searchLower ||
        o.order_sn.toLowerCase().includes(searchLower) ||
        (o.buyer_username ?? '').toLowerCase().includes(searchLower) ||
        o.items.some(
          (it) =>
            it.name.toLowerCase().includes(searchLower) || (it.variation ?? '').toLowerCase().includes(searchLower)
        )
    );

  const syncMutation = useMutation({
    mutationFn: () => api.shopeeSyncNow(),
    onSuccess: (r) => {
      queryClient.invalidateQueries({ queryKey: ['shopee-orders'] });
      showToast(
        t('shopee.syncResult', {
          defaultValue: 'Scanned {{scanned}} emails: {{orders}} new orders, {{jobs}} print jobs queued',
          scanned: r.emails_scanned,
          orders: r.new_orders,
          jobs: r.print_jobs_queued,
        }),
        'success'
      );
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: string }) => api.updateShopeeOrder(id, { status }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['shopee-orders'] }),
    onError: (e: Error) => showToast(e.message, 'error'),
  });

  const queueMutation = useMutation({
    mutationFn: ({ id, force }: { id: number; force: boolean }) => api.queueShopeeOrder(id, force),
    onSuccess: (r) => {
      queryClient.invalidateQueries({ queryKey: ['shopee-orders'] });
      showToast(
        r.queued > 0
          ? t('shopee.queuedNow', { defaultValue: '{{count}} print job(s) queued', count: r.queued })
          : t('shopee.nothingToQueue', 'Nothing to queue — no mapped items (or color not resolved, no fallback)'),
        r.queued > 0 ? 'success' : 'error'
      );
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });

  const newCount = (orders ?? []).filter((o) => o.status === 'new').length;

  return (
    // p-4 md:p-8 matches the other pages' root padding (e.g. StatsPage)
    <div className="p-4 md:p-8 space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <ShoppingBag className="w-6 h-6 text-bambu-green" />
        <h1 className="text-xl font-bold text-white">{t('shopee.title', 'Shopee Orders')}</h1>
        {newCount > 0 && (
          <span className="bg-bambu-green text-white text-xs font-bold rounded-full px-2.5 py-1">
            {t('shopee.newCount', { defaultValue: '{{count}} new', count: newCount })}
          </span>
        )}
        <div className="ml-auto flex items-center gap-2 flex-wrap">
          <div className="relative">
            <Search className="w-4 h-4 text-bambu-gray absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('shopee.searchOrders', 'Filter product / order…')}
              className="pl-8 pr-3 py-2 w-44 bg-bambu-dark-secondary border border-bambu-dark-tertiary rounded-lg text-white text-sm placeholder-bambu-gray focus:outline-none focus:border-bambu-green"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 bg-bambu-dark-secondary border border-bambu-dark-tertiary rounded-lg text-white text-sm focus:outline-none"
          >
            <option value="to_print">{t('shopee.toPrint', '🖨 To print')}</option>
            <option value="">{t('shopee.allStatuses', 'All statuses')}</option>
            {ORDER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`shopee.status.${s}`, s.replace('_', ' '))}
              </option>
            ))}
          </select>
          <Button variant="secondary" size="sm" onClick={() => setShowConfig((v) => !v)} className="flex items-center gap-2">
            <Settings2 className="w-4 h-4" />
            {t('shopee.configure', 'Configure')}
          </Button>
          <Button size="sm" onClick={() => syncMutation.mutate()} disabled={syncMutation.isPending} className="flex items-center gap-2">
            <RefreshCw className={`w-4 h-4 ${syncMutation.isPending ? 'animate-spin' : ''}`} />
            {t('shopee.syncNow', 'Sync now')}
          </Button>
        </div>
      </div>

      {showConfig && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <ShopeeSettingsPanel />
          <ShopeeColorAliasPanel />
          <div className="lg:col-span-2">
            <ShopeeMappingsPanel draft={mappingDraft} onDraftApplied={() => setMappingDraft(null)} />
          </div>
        </div>
      )}

      <Card>
        <CardContent>
          {isLoading ? (
            <p className="text-bambu-gray text-sm py-8 text-center">{t('common.loading')}</p>
          ) : visibleOrders.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <ShoppingBag className="w-10 h-10 text-bambu-gray mx-auto" />
              <p className="text-bambu-gray">
                {!orders || orders.length === 0
                  ? t('shopee.empty', 'No orders yet — configure email polling and press Sync now.')
                  : t('shopee.emptyFiltered', 'Nothing matches this view — change the filter or search.')}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-bambu-gray text-left border-b border-bambu-dark-tertiary">
                    <th className="py-2 pr-4 font-medium">{t('shopee.order', 'Order')}</th>
                    <th className="py-2 pr-4 font-medium">{t('shopee.buyer', 'Buyer')}</th>
                    <th className="py-2 pr-4 font-medium">{t('shopee.items', 'Items')}</th>
                    <th className="py-2 pr-4 font-medium text-right">{t('shopee.total', 'Total')}</th>
                    <th className="py-2 pr-4 font-medium">{t('shopee.deliverBy', 'Deliver by')}</th>
                    <th className="py-2 pr-4 font-medium">{t('shopee.statusLabel', 'Status')}</th>
                    <th className="py-2 font-medium"></th>
                  </tr>
                </thead>
                <tbody>
                  {visibleOrders.map((order) => (
                    <tr key={order.id} className="border-b border-bambu-dark-tertiary/50 align-top">
                      <td className="py-3 pr-4 whitespace-nowrap">
                        {order.seller_center_url ? (
                          <a
                            href={order.seller_center_url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-bambu-green hover:underline inline-flex items-center gap-1"
                          >
                            #{order.order_sn}
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          <span className="text-white">#{order.order_sn}</span>
                        )}
                        <p className="text-bambu-gray text-xs">
                          {order.order_date ? new Date(order.order_date).toLocaleString() : ''}
                        </p>
                      </td>
                      <td className="py-3 pr-4 text-bambu-gray-light">{order.buyer_username ?? '—'}</td>
                      <td className="py-3 pr-4">
                        {order.items.length === 0 ? (
                          <span className="text-bambu-gray">—</span>
                        ) : (
                          <ul className="space-y-1">
                            {order.items.map((item) => (
                              <li key={item.id} className="text-bambu-gray-light">
                                <span className="text-white">{item.quantity}×</span> {item.name}
                                {item.variation && <span className="text-bambu-gray"> · {item.variation}</span>}
                                {item.queued_count > 0 && (
                                  <span className="text-blue-400 text-xs ml-1">
                                    ({t('shopee.queuedJobs', { defaultValue: '{{count}} queued', count: item.queued_count })})
                                  </span>
                                )}
                                {item.no_print && (
                                  <span className="text-teal-400 text-xs ml-1">
                                    ({t('shopee.noPrintBadge', 'stock — no print')})
                                  </span>
                                )}
                                {item.color_unresolved && (
                                  <span className="text-rose-400 text-xs ml-1">
                                    (
                                    {item.queued_count > 0
                                      ? t('shopee.fallbackColorBadge', 'fallback color — add alias')
                                      : t('shopee.unknownColorBadge', 'unknown color — not queued')}
                                    )
                                  </span>
                                )}
                                {item.queued_count === 0 && !item.no_print && item.mapping_id == null && (
                                  <>
                                    <span className="text-amber-400 text-xs ml-1">
                                      ({t('shopee.noMappingBadge', 'no mapping')})
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => startMappingDraft(item)}
                                      className="text-bambu-green text-xs ml-1.5 underline underline-offset-2 hover:text-bambu-green/80"
                                      title={t(
                                        'shopee.draftMappingHint',
                                        'Auto-draft a mapping from this item — review it in the form below and press Add'
                                      )}
                                    >
                                      {t('shopee.draftMapping', '+ Map')}
                                    </button>
                                  </>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-right text-white whitespace-nowrap">
                        {order.total != null ? `฿${order.total.toLocaleString()}` : '—'}
                      </td>
                      <td className="py-3 pr-4">
                        <DeliverBy order={order} />
                      </td>
                      <td className="py-3 pr-4">
                        <StatusChip status={order.status} />
                      </td>
                      <td className="py-3">
                        <div className="flex items-center gap-1.5">
                          <select
                            value={order.status}
                            onChange={(e) => updateMutation.mutate({ id: order.id, status: e.target.value })}
                            className="px-2 py-1 bg-bambu-dark-secondary border border-bambu-dark-tertiary rounded text-bambu-gray-light text-xs focus:outline-none"
                          >
                            {ORDER_STATUSES.map((s) => (
                              <option key={s} value={s}>
                                {t(`shopee.status.${s}`, s.replace('_', ' '))}
                              </option>
                            ))}
                          </select>
                          {['new', 'manual', 'queued'].includes(order.status) &&
                            order.items.some((it) => !it.no_print) && (
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled={queueMutation.isPending}
                                onClick={() => {
                                  // Nothing left to queue normally → offer a forced
                                  // re-queue (for cancelled/deleted queue jobs)
                                  const force = order.items.every((it) => it.queued_count > 0 || it.no_print);
                                  if (
                                    force &&
                                    !window.confirm(
                                      t(
                                        'shopee.requeueConfirm',
                                        'Print jobs were already created for this order. Queue again anyway? (If the old jobs are still in the print queue this will duplicate them.)'
                                      )
                                    )
                                  )
                                    return;
                                  queueMutation.mutate({ id: order.id, force });
                                }}
                                title={t('shopee.queueNowHint', 'Create print jobs from mappings for this order now')}
                              >
                                {t('shopee.queueNow', 'Queue')}
                              </Button>
                            )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
