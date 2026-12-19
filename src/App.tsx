import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Clock,
  Cloud,
  Copy,
  ExternalLink,
  Eye,
  GripVertical,
  Home,
  KeyRound,
  LayoutGrid,
  List,
  Lock,
  Menu,
  Moon,
  Pencil,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Star,
  Sun,
  Trash2,
  User,
  X,
} from 'lucide-react';
import heroBannerImg from './assets/images/hero_mascot_banner_1797644405710.jpg';
import schoolSuppliesImg from './assets/images/kawaii_school_supplies_1797644403569.jpg';
import { AppDetailModal } from './components/AppDetailModal';
import { AppFormModal } from './components/AppFormModal';
import { AppLogo } from './components/AppLogo';
import { useFirebase } from './components/FirebaseProvider';
import { SecuritySettingsModal } from './components/SecuritySettingsModal';
import { SystemSettingsView } from './components/SystemSettingsView';
import { VaultGatePanel } from './components/VaultGatePanel';
import { getCategoryTheme } from './lib/categoryTheme';
import {
  createAdminKeySlot,
  decryptEnvelopeWithDek,
  decryptVaultWithSession,
  encryptVaultWithDek,
  generateVaultDek,
  unwrapAdminSlot,
  VAULT_SENTINEL,
} from './lib/crypto';
import {
  consumeWorkspaceInviteFromUrl,
  createPersonalSharedWorkspace,
  createWorkspaceInvite,
  DEFAULT_SHARED_WORKSPACE_ID,
  fetchCloudWorkspaceState,
  getEnvelopeSignature,
  getLocalDeviceIdentity,
  getSavedWorkspaceId,
  joinWorkspaceWithCode,
  listWorkspaceInvites,
  listWorkspaceMembers,
  parseWorkspaceInviteInput,
  propagateWorkspaceMembersToDocs,
  registerConnectedDevice,
  removeConnectedDevice,
  removeWorkspaceMember,
  resolveSharedWorkspaceAccess,
  revokeWorkspaceInvite,
  saveCloudSystemName,
  saveEncryptedVaultToFirestore,
  subscribeCloudWorkspace,
  syncPublicAppsToFirestore,
  updatePublicAppLastUsedInFirestore,
} from './lib/firebaseSync';
import { createSampleApps } from './lib/sampleApps';
import {
  clearStoredEnvelope,
  downloadEncryptedBackup,
  getEnvelopeAdmins,
  getPublicAppsSource,
  loadPublicApps,
  loadStoredEnvelope,
  loadSystemName,
  savePublicApps,
  saveStoredEnvelope,
  saveSystemName,
  toPublicAppEntry,
} from './lib/storage';
import { validateTargetUrl } from './lib/urlSafety';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_SETTINGS,
  DEFAULT_SYSTEM_NAME,
  type AdminKeySlot,
  type AdminRole,
  type AppItem,
  type DecryptedVaultPayload,
  type EncryptedVaultEnvelope,
  type EncryptedVaultEnvelopeV2,
  type LogoType,
  type PublicAppEntry,
  type SyncedDeviceInfo,
  type VaultSettings,
  type WorkspaceInviteInfo,
  type WorkspaceMemberInfo,
} from './types/vault';

type NavFilter =
  | { type: 'home' }
  | { type: 'all' }
  | { type: 'favorites' }
  | { type: 'recent' }
  | { type: 'category'; category: string }
  | { type: 'system' };

interface ClipboardNotice {
  label: string;
  isSensitive: boolean;
  secondsLeft: number;
}

const THEME_PREF_KEY = 'keystone_theme_pref_v1';
const INITIAL_URL_INVITE = consumeWorkspaceInviteFromUrl();

function loadInitialPublicApps(): PublicAppEntry[] {
  // Clean up any legacy unencrypted workspace storage key
  try {
    localStorage.removeItem('keystone_apps_workspace_v1');
  } catch {
    // ignore storage errors
  }

  const existing = loadPublicApps();
  if (existing) {
    return existing;
  }

  const samples = createSampleApps().map(toPublicAppEntry);
  savePublicApps(samples, 'sample');
  return samples;
}

function loadInitialTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem(THEME_PREF_KEY);
    return saved === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export default function App() {
  const {
    authReady,
    user: firebaseUser,
    projectId,
    isSigningIn,
    authError,
    unauthorizedDomain,
    anonymousAuthDisabled,
    syncError,
    connectWithoutGoogle,
    signInWithGoogle,
    setSyncStatus,
    clearAuthError,
  } = useFirebase();

  const [publicApps, setPublicApps] = useState<PublicAppEntry[]>(() =>
    loadInitialPublicApps()
  );
  const [envelope, setEnvelope] = useState<EncryptedVaultEnvelope | null>(() =>
    loadStoredEnvelope()
  );
  const [connectedDevices, setConnectedDevices] = useState<SyncedDeviceInfo[]>([]);
  const currentDeviceId = useMemo(() => getLocalDeviceIdentity().id, []);

  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>(() =>
    getSavedWorkspaceId()
  );
  const [isWorkspaceOwner, setIsWorkspaceOwner] = useState(false);
  const [workspaceInvites, setWorkspaceInvites] = useState<WorkspaceInviteInfo[]>([]);
  const [workspaceMembers, setWorkspaceMembers] = useState<WorkspaceMemberInfo[]>([]);
  const [needsInvitePrompt, setNeedsInvitePrompt] = useState<{
    workspaceId: string;
  } | null>(null);
  const [inviteWsInput, setInviteWsInput] = useState(
    () => INITIAL_URL_INVITE.workspaceId || DEFAULT_SHARED_WORKSPACE_ID
  );
  const [inviteCodeInput, setInviteCodeInput] = useState(
    () => INITIAL_URL_INVITE.inviteCode || ''
  );
  const [inviteJoinError, setInviteJoinError] = useState<string | null>(null);
  const [isJoiningInvite, setIsJoiningInvite] = useState(false);
  const [reconnectTick, setReconnectTick] = useState(0);

  const [systemName, setSystemName] = useState<string>(() => loadSystemName());
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [activeAdminId, setActiveAdminId] = useState<string | null>(null);
  const [vaultApps, setVaultApps] = useState<AppItem[]>([]);
  const [customCategories, setCustomCategories] = useState<string[]>([]);
  const [settings, setSettings] = useState<VaultSettings>(() => ({
    ...DEFAULT_SETTINGS,
    theme: loadInitialTheme(),
  }));

  // Active 256-bit Data Encryption Key kept strictly in memory only while unlocked
  const dekRef = useRef<Uint8Array | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const searchInputRef = useRef<HTMLInputElement>(null);
  const pendingActionRef = useRef<'add' | 'settings' | null>(null);
  const envelopeRef = useRef(envelope);
  const lastLocalEnvelopeSigRef = useRef<string>('');
  const cloudWriteQueueRef = useRef<Promise<void>>(Promise.resolve());
  const publicAppsRef = useRef(publicApps);
  const systemNameRef = useRef(systemName);
  const isUnlockedRef = useRef(isUnlocked);
  const activeAdminIdRef = useRef(activeAdminId);
  const workspaceIdRef = useRef(activeWorkspaceId);
  const needsInviteRef = useRef(needsInvitePrompt !== null);
  const pendingUrlInviteRef = useRef<{
    workspaceId?: string;
    inviteCode?: string;
  } | null>(INITIAL_URL_INVITE.inviteCode ? INITIAL_URL_INVITE : null);

  useEffect(() => {
    envelopeRef.current = envelope;
  }, [envelope]);

  useEffect(() => {
    publicAppsRef.current = publicApps;
  }, [publicApps]);

  useEffect(() => {
    systemNameRef.current = systemName;
  }, [systemName]);

  useEffect(() => {
    isUnlockedRef.current = isUnlocked;
  }, [isUnlocked]);

  useEffect(() => {
    activeAdminIdRef.current = activeAdminId;
  }, [activeAdminId]);

  useEffect(() => {
    workspaceIdRef.current = activeWorkspaceId;
  }, [activeWorkspaceId]);

  useEffect(() => {
    needsInviteRef.current = needsInvitePrompt !== null;
  }, [needsInvitePrompt]);

  const [navFilter, setNavFilter] = useState<NavFilter>({ type: 'home' });
  const [showAuthGate, setShowAuthGate] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingApp, setEditingApp] = useState<AppItem | null>(null);
  const [detailApp, setDetailApp] = useState<AppItem | null>(null);
  const [pendingDeleteApp, setPendingDeleteApp] = useState<AppItem | null>(null);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);

  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const [clipboardNotice, setClipboardNotice] = useState<ClipboardNotice | null>(null);
  const [idleSecondsLeft, setIdleSecondsLeft] = useState<number | null>(null);

  const lockVault = useCallback(() => {
    if (dekRef.current) {
      dekRef.current.fill(0);
      dekRef.current = null;
    }
    pendingActionRef.current = null;
    isUnlockedRef.current = false;
    activeAdminIdRef.current = null;
    setActiveAdminId(null);
    setVaultApps([]);
    setCustomCategories([]);
    setIsUnlocked(false);
    setShowAuthGate(false);
    setNavFilter({ type: 'home' });
    setDetailApp(null);
    setEditingApp(null);
    setPendingDeleteApp(null);
    setFormModalOpen(false);
    setSettingsModalOpen(false);
    setIdleSecondsLeft(null);
  }, []);

  const applyRemoteEncryptedEnvelope = useCallback(
    async (cloudEnv: EncryptedVaultEnvelopeV2) => {
      const activeDek = dekRef.current;
      if (!isUnlockedRef.current || !activeDek) return;

      const currentAdmin = activeAdminIdRef.current;
      if (
        currentAdmin &&
        !cloudEnv.keySlots.some((slot) => slot.id === currentAdmin)
      ) {
        lockVault();
        return;
      }

      try {
        const payload = await decryptEnvelopeWithDek(cloudEnv, activeDek);
        const sorted = [...payload.apps].sort((a, b) => a.sort_order - b.sort_order);
        const resolvedSystemName = saveSystemName(
          payload.settings?.systemName || systemNameRef.current || DEFAULT_SYSTEM_NAME
        );

        setVaultApps(sorted);
        setCustomCategories(payload.customCategories ?? []);
        setSystemName(resolvedSystemName);
        setSettings((prev) => ({
          ...DEFAULT_SETTINGS,
          ...payload.settings,
          theme: payload.settings?.theme ?? prev.theme,
          systemName: resolvedSystemName,
        }));

        const nextPublic = sorted.map(toPublicAppEntry);
        savePublicApps(nextPublic, 'cloud');
        setPublicApps(nextPublic);
      } catch {
        lockVault();
      }
    },
    [lockVault]
  );

  // Sync browser document title with systemName
  useEffect(() => {
    document.title = systemName;
  }, [systemName]);

  // Connect Firestore real-time cloud sync to shared workspace when Google Firebase user is authenticated
  useEffect(() => {
    if (!authReady || !firebaseUser) {
      setConnectedDevices([]);
      setWorkspaceInvites([]);
      setWorkspaceMembers([]);
      setIsWorkspaceOwner(false);
      setNeedsInvitePrompt(null);
      return;
    }
    const isCloudEligible = firebaseUser.isAnonymous || firebaseUser.emailVerified;
    if (!isCloudEligible) {
      setSyncStatus('error', 'บัญชีนี้ยังไม่ได้รับการยืนยันสำหรับการซิงก์');
      return;
    }

    let cancelled = false;
    let unsubscribe: (() => void) | null = null;
    let lastDeviceHeartbeat = 0;

    async function initCloudSync(
      uid: string,
      email: string | null | undefined,
      allowLegacyMigration: boolean
    ) {
      setSyncStatus('syncing');
      try {
        const targetWsId = workspaceIdRef.current || DEFAULT_SHARED_WORKSPACE_ID;

        const urlInvite = pendingUrlInviteRef.current;
        if (urlInvite?.inviteCode) {
          const inviteCode = urlInvite.inviteCode;
          pendingUrlInviteRef.current = null;
          const joinWs = urlInvite.workspaceId || DEFAULT_SHARED_WORKSPACE_ID;
          try {
            await joinWorkspaceWithCode(
              uid,
              joinWs,
              inviteCode,
              getLocalDeviceIdentity().deviceName
            );
            if (joinWs !== targetWsId) {
              workspaceIdRef.current = joinWs;
              setActiveWorkspaceId(joinWs);
              return;
            }
          } catch (joinErr) {
            if (!cancelled) {
              setInviteWsInput(joinWs);
              setInviteCodeInput(inviteCode);
              setInviteJoinError(
                joinErr instanceof Error
                  ? joinErr.message
                  : 'ไม่สามารถเชื่อมต่อด้วยลิงก์เชิญนี้ได้'
              );
            }
          }
        }

        const access = await resolveSharedWorkspaceAccess(
          uid,
          email,
          targetWsId,
          systemNameRef.current,
          allowLegacyMigration
        );
        if (cancelled) return;

        if (access.status === 'needs_invite') {
          setNeedsInvitePrompt({ workspaceId: access.workspaceId });
          setInviteWsInput(access.workspaceId);
          setConnectedDevices([]);
          setWorkspaceInvites([]);
          setWorkspaceMembers([]);
          setIsWorkspaceOwner(false);
          setSyncStatus('idle');
          return;
        }

        setNeedsInvitePrompt(null);
        setInviteJoinError(null);
        setIsWorkspaceOwner(access.isOwner);
        workspaceIdRef.current = access.workspaceId;

        if (access.isOwner && access.memberUids.length > 1) {
          await propagateWorkspaceMembersToDocs(
            access.workspaceId,
            access.memberUids,
            uid
          ).catch(() => {});
        }

        await registerConnectedDevice(uid, access.workspaceId);
        lastDeviceHeartbeat = Date.now();
        if (cancelled) return;

        const [cloud, members, invites] = await Promise.all([
          fetchCloudWorkspaceState(uid, access.workspaceId),
          listWorkspaceMembers(uid, access.workspaceId, access.isOwner).catch(() => []),
          access.isOwner
            ? listWorkspaceInvites(uid, access.workspaceId).catch(() => [])
            : Promise.resolve([]),
        ]);
        if (cancelled) return;

        setWorkspaceMembers(members);
        setWorkspaceInvites(invites);

        if (cloud.systemName) {
          const cleaned = saveSystemName(cloud.systemName);
          setSystemName(cleaned);
          setSettings((prev) => ({ ...prev, systemName: cleaned }));
        }

        const localEnv = envelopeRef.current;
        const localSource = getPublicAppsSource();
        const hasUnpushedLocalChanges = localSource === 'user';
        const sameVault = Boolean(
          localEnv?.version === 2 &&
            cloud.envelope?.version === 2 &&
            localEnv.keySlots.some((ls) =>
              cloud.envelope!.keySlots.some((cs) => cs.id === ls.id)
            )
        );
        const envelopeDiffers =
          getEnvelopeSignature(localEnv) !== getEnvelopeSignature(cloud.envelope);

        const pushingNewerSameVault = Boolean(
          localEnv &&
            localEnv.version === 2 &&
            (!cloud.envelope ||
              (sameVault &&
                hasUnpushedLocalChanges &&
                localEnv.updatedAt > cloud.envelope.updatedAt))
        );

        if (cloud.envelope) {
          if (pushingNewerSameVault && localEnv && localEnv.version === 2) {
            lastLocalEnvelopeSigRef.current = getEnvelopeSignature(localEnv);
            await saveEncryptedVaultToFirestore(uid, access.workspaceId, localEnv);
            await syncPublicAppsToFirestore(
              uid,
              access.workspaceId,
              publicAppsRef.current
            );
            savePublicApps(publicAppsRef.current, 'cloud');
          } else if (
            !localEnv ||
            localEnv.version !== 2 ||
            !sameVault ||
            envelopeDiffers
          ) {
            saveStoredEnvelope(cloud.envelope);
            envelopeRef.current = cloud.envelope;
            setEnvelope(cloud.envelope);
            if (isUnlockedRef.current && dekRef.current) {
              await applyRemoteEncryptedEnvelope(cloud.envelope);
            }
          }
        } else if (localEnv && localEnv.version === 2) {
          lastLocalEnvelopeSigRef.current = getEnvelopeSignature(localEnv);
          await saveEncryptedVaultToFirestore(uid, access.workspaceId, localEnv);
          if (localSource !== 'sample' || !cloud.hasSyncedPublicApps) {
            await syncPublicAppsToFirestore(
              uid,
              access.workspaceId,
              publicAppsRef.current
            );
            savePublicApps(publicAppsRef.current, 'cloud');
          }
        }

        if (!pushingNewerSameVault) {
          if (cloud.hasSyncedPublicApps) {
            savePublicApps(cloud.publicApps, 'cloud');
            setPublicApps(cloud.publicApps);
          } else if (publicAppsRef.current.length > 0) {
            await syncPublicAppsToFirestore(
              uid,
              access.workspaceId,
              publicAppsRef.current
            );
            savePublicApps(publicAppsRef.current, 'cloud');
          }
        }

        if (cancelled) return;
        setSyncStatus('synced');

        unsubscribe = subscribeCloudWorkspace(uid, access.workspaceId, {
          onSystemName: (cloudName) => {
            const cleaned = saveSystemName(cloudName);
            setSystemName(cleaned);
            setSettings((prev) => ({ ...prev, systemName: cleaned }));
          },
          onMembersChanged: (memberUids) => {
            if (!memberUids.includes(uid)) {
              setNeedsInvitePrompt({ workspaceId: access.workspaceId });
              setConnectedDevices([]);
              setWorkspaceMembers([]);
              setWorkspaceInvites([]);
              setIsWorkspaceOwner(false);
              return;
            }
            propagateWorkspaceMembersToDocs(
              access.workspaceId,
              memberUids,
              access.isOwner ? uid : undefined
            ).catch(() => {});
            listWorkspaceMembers(uid, access.workspaceId, access.isOwner)
              .then((list) => {
                if (!cancelled) setWorkspaceMembers(list);
              })
              .catch(() => {});
          },
          onPublicApps: (cloudApps, meta) => {
            savePublicApps(cloudApps, 'cloud');
            setPublicApps(cloudApps);
            if (isUnlockedRef.current && cloudApps.length > 0) {
              const cloudUsageById = new Map<string, number>();
              for (const item of cloudApps) {
                if (typeof item.lastUsedAt === 'number') {
                  cloudUsageById.set(item.id, item.lastUsedAt);
                }
              }
              if (cloudUsageById.size > 0) {
                setVaultApps((prev) => {
                  let changed = false;
                  const updated = prev.map((app) => {
                    const remoteUsed = cloudUsageById.get(app.id);
                    if (
                      typeof remoteUsed === 'number' &&
                      remoteUsed > (app.lastUsedAt ?? 0)
                    ) {
                      changed = true;
                      return { ...app, lastUsedAt: remoteUsed };
                    }
                    return app;
                  });
                  return changed ? updated : prev;
                });
              }
            }
            if (!meta.hasPendingWrites && !meta.fromCache) {
              setSyncStatus('synced');
            }
          },
          onEnvelope: (cloudEnv, meta) => {
            const curr = envelopeRef.current;
            const remoteSig = getEnvelopeSignature(cloudEnv);
            const currSig = getEnvelopeSignature(curr);
            if (remoteSig === currSig) {
              if (!meta.hasPendingWrites && !meta.fromCache) {
                setSyncStatus('synced');
              }
              return;
            }
            if (remoteSig === lastLocalEnvelopeSigRef.current) {
              if (!meta.hasPendingWrites && !meta.fromCache) {
                setSyncStatus('synced');
              }
              return;
            }
            saveStoredEnvelope(cloudEnv);
            envelopeRef.current = cloudEnv;
            setEnvelope(cloudEnv);
            if (isUnlockedRef.current && dekRef.current) {
              void applyRemoteEncryptedEnvelope(cloudEnv);
            }
            if (!meta.hasPendingWrites && !meta.fromCache) {
              setSyncStatus('synced');
            }
          },
          onDevices: (devices) => {
            setConnectedDevices(devices);
          },
          onError: (err) => {
            const msg = err.message.includes('Quota exceeded')
              ? 'โควตาการใช้งาน Firestore วันนี้เต็มแล้ว โควตาจะรีเซ็ตในวันถัดไป'
              : 'เกิดข้อผิดพลาดในการซิงก์ข้อมูลกับ Firebase';
            setSyncStatus('error', msg);
          },
        });
      } catch (err) {
        if (!cancelled) {
          const raw = err instanceof Error ? err.message : String(err);
          const msg = raw.includes('Quota exceeded')
            ? 'โควตาการใช้งาน Firestore วันนี้เต็มแล้ว โควตาจะรีเซ็ตในวันถัดไป'
            : 'ไม่สามารถเชื่อมต่อฐานข้อมูล Firebase ได้';
          setSyncStatus('error', msg);
        }
      }
    }

    initCloudSync(
      firebaseUser.uid,
      firebaseUser.email,
      Boolean(!firebaseUser.isAnonymous && firebaseUser.emailVerified)
    );

    const handleVisibilityRefresh = () => {
      if (
        document.visibilityState === 'visible' &&
        firebaseUser &&
        (firebaseUser.isAnonymous || firebaseUser.emailVerified) &&
        !needsInviteRef.current &&
        Date.now() - lastDeviceHeartbeat > 5 * 60 * 1000
      ) {
        lastDeviceHeartbeat = Date.now();
        registerConnectedDevice(firebaseUser.uid, workspaceIdRef.current).catch(
          () => {}
        );
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityRefresh);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityRefresh);
      if (unsubscribe) unsubscribe();
    };
  }, [
    authReady,
    firebaseUser,
    activeWorkspaceId,
    reconnectTick,
    setSyncStatus,
    applyRemoteEncryptedEnvelope,
  ]);

  // Keep open detail modal synced with real-time vault updates
  useEffect(() => {
    setDetailApp((prev) => {
      if (!prev) return null;
      return vaultApps.find((item) => item.id === prev.id) ?? null;
    });
  }, [vaultApps]);

  // Sync theme on <html> element & theme pref
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_PREF_KEY, settings.theme);
    } catch {
      // ignore
    }
  }, [settings.theme]);

  const persistEncryptedVault = useCallback(
    async (
      nextApps: AppItem[],
      nextCategories: string[],
      nextSettings: VaultSettings,
      overrideKeySlots?: AdminKeySlot[],
      overrideDek?: Uint8Array
    ) => {
      const dek = overrideDek ?? dekRef.current;
      if (!dek) {
        throw new Error('เซสชันถูกล็อก กรุณาปลดล็อกใหม่อีกครั้ง');
      }

      const currentEnv = envelopeRef.current;
      const keySlots =
        overrideKeySlots ?? (currentEnv?.version === 2 ? currentEnv.keySlots : []);
      if (keySlots.length === 0) {
        throw new Error('ไม่พบบัญชีผู้ดูแลระบบสำหรับเข้ารหัสคลัง');
      }

      const payload: DecryptedVaultPayload = {
        schemaVersion: 1,
        sentinel: VAULT_SENTINEL,
        apps: nextApps,
        customCategories: nextCategories,
        settings: nextSettings,
      };

      const nextEnvelope = await encryptVaultWithDek(payload, dek, keySlots);
      lastLocalEnvelopeSigRef.current = getEnvelopeSignature(nextEnvelope);
      saveStoredEnvelope(nextEnvelope);
      envelopeRef.current = nextEnvelope;
      setEnvelope(nextEnvelope);

      const nextPublic = nextApps.map(toPublicAppEntry);
      savePublicApps(nextPublic, 'user');
      setPublicApps(nextPublic);

      if (
        firebaseUser &&
        (firebaseUser.isAnonymous || firebaseUser.emailVerified) &&
        !needsInviteRef.current
      ) {
        const targetUid = firebaseUser.uid;
        const targetWs = workspaceIdRef.current;
        setSyncStatus('syncing');
        const runSync = async () => {
          try {
            await saveEncryptedVaultToFirestore(targetUid, targetWs, nextEnvelope);
            await syncPublicAppsToFirestore(targetUid, targetWs, nextPublic);
            if (
              getEnvelopeSignature(envelopeRef.current) ===
              getEnvelopeSignature(nextEnvelope)
            ) {
              savePublicApps(nextPublic, 'cloud');
            }
            setSyncStatus('synced');
          } catch (err) {
            const raw = err instanceof Error ? err.message : String(err);
            setSyncStatus(
              'error',
              raw.includes('Quota exceeded')
                ? 'โควตาการใช้งาน Firestore วันนี้เต็มแล้ว'
                : 'บันทึกในเครื่องแล้ว แต่ซิงก์ Firebase ไม่สำเร็จ'
            );
          }
        };
        const queued = cloudWriteQueueRef.current.then(runSync, runSync);
        cloudWriteQueueRef.current = queued;
        await queued;
      }
    },
    [firebaseUser, setSyncStatus]
  );

  // Activity tracking & Auto-Lock timer while unlocked
  useEffect(() => {
    if (!isUnlocked) return;

    const resetActivity = () => {
      lastActivityRef.current = Date.now();
    };

    const events: Array<keyof WindowEventMap> = [
      'mousemove',
      'keydown',
      'pointerdown',
      'scroll',
    ];
    events.forEach((evt) => window.addEventListener(evt, resetActivity, { passive: true }));

    const interval = window.setInterval(() => {
      if (settings.autoLockMinutes <= 0) {
        setIdleSecondsLeft(null);
        return;
      }
      const limitMs = settings.autoLockMinutes * 60 * 1000;
      const elapsed = Date.now() - lastActivityRef.current;
      const remaining = Math.max(0, Math.ceil((limitMs - elapsed) / 1000));
      setIdleSecondsLeft(remaining);
      if (remaining <= 0) {
        lockVault();
      }
    }, 1000);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, resetActivity));
      window.clearInterval(interval);
    };
  }, [isUnlocked, settings.autoLockMinutes, lockVault]);

  // Global keyboard shortcuts: Cmd/Ctrl+K for Search, Cmd/Ctrl+L for Lock
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (isUnlocked && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        lockVault();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isUnlocked, lockVault]);

  // Clipboard countdown & automatic clear
  useEffect(() => {
    if (!clipboardNotice) return;

    const timer = window.setInterval(() => {
      setClipboardNotice((prev) => {
        if (!prev) return null;
        if (prev.secondsLeft <= 1) {
          if (prev.isSensitive && navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(' ').catch(() => {});
          }
          return null;
        }
        return { ...prev, secondsLeft: prev.secondsLeft - 1 };
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [clipboardNotice !== null]);

  function fulfillPendingAction() {
    const action = pendingActionRef.current;
    pendingActionRef.current = null;
    if (action === 'add') {
      setEditingApp(null);
      setFormModalOpen(true);
    } else if (action === 'settings') {
      setSettingsModalOpen(true);
    }
  }

  async function handleCreateVault(params: {
    username: string;
    displayName: string;
    masterPassword: string;
  }) {
    // Seed encrypted credentials for current public apps so user keeps their Home apps seamlessly
    const sampleCredSource = createSampleApps();
    const initialVaultApps: AppItem[] = publicApps.map((pub) => {
      const sampleMatch = sampleCredSource.find((s) => s.name === pub.name);
      return {
        ...pub,
        credentials: sampleMatch
          ? sampleMatch.credentials
          : { username: '', password: '', notes: '' },
      };
    });

    const initialSettings: VaultSettings = {
      ...DEFAULT_SETTINGS,
      systemName,
      theme: settings.theme,
    };

    const newDek = generateVaultDek();
    const initialSlot = await createAdminKeySlot({
      username: params.username,
      displayName: params.displayName,
      role: 'super_admin',
      password: params.masterPassword,
      dekBytes: newDek,
    });

    await persistEncryptedVault(
      initialVaultApps,
      [],
      initialSettings,
      [initialSlot],
      newDek
    );
    dekRef.current = newDek;
    activeAdminIdRef.current = initialSlot.id;
    isUnlockedRef.current = true;
    setActiveAdminId(initialSlot.id);
    lastActivityRef.current = Date.now();
    setVaultApps(initialVaultApps);
    setCustomCategories([]);
    setSettings(initialSettings);
    setIsUnlocked(true);
    setShowAuthGate(false);
    setNavFilter({ type: 'all' });
    fulfillPendingAction();
  }

  async function handleUnlockVault(masterPassword: string, adminId?: string) {
    if (!envelope) {
      throw new Error('ไม่พบคลังข้อมูลในเบราว์เซอร์');
    }
    const res = await decryptVaultWithSession(envelope, masterPassword, adminId);
    const sorted = [...res.payload.apps].sort((a, b) => a.sort_order - b.sort_order);

    if (res.wasMigratedFromV1) {
      saveStoredEnvelope(res.envelope);
      envelopeRef.current = res.envelope;
      setEnvelope(res.envelope);
    }

    const resolvedSystemName = saveSystemName(
      res.payload.settings?.systemName || systemName || DEFAULT_SYSTEM_NAME
    );
    setSystemName(resolvedSystemName);

    dekRef.current = res.dekBytes;
    activeAdminIdRef.current = res.activeAdminId;
    isUnlockedRef.current = true;
    setActiveAdminId(res.activeAdminId);
    lastActivityRef.current = Date.now();
    setVaultApps(sorted);
    setCustomCategories(res.payload.customCategories ?? []);
    setSettings({
      ...DEFAULT_SETTINGS,
      ...res.payload.settings,
      systemName: resolvedSystemName,
    });
    setIsUnlocked(true);
    setShowAuthGate(false);
    setNavFilter({ type: 'all' });

    const prevPublic = publicAppsRef.current;
    const nextPublic = sorted.map(toPublicAppEntry);
    savePublicApps(nextPublic, 'user');
    setPublicApps(nextPublic);

    const publicAppsDiffer =
      prevPublic.length !== nextPublic.length ||
      nextPublic.some((item, idx) => {
        const prev = prevPublic[idx];
        return (
          !prev ||
          prev.id !== item.id ||
          prev.name !== item.name ||
          prev.target_url !== item.target_url ||
          prev.logo_type !== item.logo_type ||
          prev.logo_value !== item.logo_value ||
          prev.category !== item.category ||
          prev.sort_order !== item.sort_order ||
          prev.is_favorite !== item.is_favorite
        );
      });

    if (
      firebaseUser &&
      (firebaseUser.isAnonymous || firebaseUser.emailVerified) &&
      !needsInviteRef.current
    ) {
      if (res.wasMigratedFromV1) {
        lastLocalEnvelopeSigRef.current = getEnvelopeSignature(res.envelope);
        const queued = cloudWriteQueueRef.current.then(
          () =>
            saveEncryptedVaultToFirestore(
              firebaseUser.uid,
              workspaceIdRef.current,
              res.envelope
            ),
          () =>
            saveEncryptedVaultToFirestore(
              firebaseUser.uid,
              workspaceIdRef.current,
              res.envelope
            )
        );
        cloudWriteQueueRef.current = queued;
        queued.catch(() => {});
      }
      if (res.wasMigratedFromV1 || publicAppsDiffer) {
        const queuedApps = cloudWriteQueueRef.current.then(
          () =>
            syncPublicAppsToFirestore(
              firebaseUser.uid,
              workspaceIdRef.current,
              nextPublic
            ),
          () =>
            syncPublicAppsToFirestore(
              firebaseUser.uid,
              workspaceIdRef.current,
              nextPublic
            )
        );
        cloudWriteQueueRef.current = queuedApps;
        queuedApps.catch(() => {});
      }
    }

    fulfillPendingAction();
  }

  async function handleImportEnvelope(
    imported: EncryptedVaultEnvelope,
    masterPassword: string,
    adminId?: string
  ) {
    const res = await decryptVaultWithSession(imported, masterPassword, adminId);
    const sorted = [...res.payload.apps].sort((a, b) => a.sort_order - b.sort_order);

    lastLocalEnvelopeSigRef.current = getEnvelopeSignature(res.envelope);
    saveStoredEnvelope(res.envelope);
    envelopeRef.current = res.envelope;
    setEnvelope(res.envelope);

    const resolvedSystemName = saveSystemName(
      res.payload.settings?.systemName || DEFAULT_SYSTEM_NAME
    );
    setSystemName(resolvedSystemName);

    dekRef.current = res.dekBytes;
    activeAdminIdRef.current = res.activeAdminId;
    isUnlockedRef.current = true;
    setActiveAdminId(res.activeAdminId);
    lastActivityRef.current = Date.now();
    setVaultApps(sorted);
    setCustomCategories(res.payload.customCategories ?? []);
    setSettings({
      ...DEFAULT_SETTINGS,
      ...res.payload.settings,
      systemName: resolvedSystemName,
    });
    setIsUnlocked(true);
    setShowAuthGate(false);
    setNavFilter({ type: 'all' });

    const nextPublic = sorted.map(toPublicAppEntry);
    savePublicApps(nextPublic, 'user');
    setPublicApps(nextPublic);

    if (
      firebaseUser &&
      (firebaseUser.isAnonymous || firebaseUser.emailVerified) &&
      !needsInviteRef.current
    ) {
      const targetUid = firebaseUser.uid;
      const targetWs = workspaceIdRef.current;
      const runImportSync = async () => {
        await saveEncryptedVaultToFirestore(targetUid, targetWs, res.envelope);
        await syncPublicAppsToFirestore(targetUid, targetWs, nextPublic);
      };
      const queued = cloudWriteQueueRef.current.then(runImportSync, runImportSync);
      cloudWriteQueueRef.current = queued;
      queued.catch(() => {});
    }

    fulfillPendingAction();
  }

  function handleResetVault() {
    clearStoredEnvelope();
    envelopeRef.current = null;
    setEnvelope(null);
    lockVault();
  }

  const allCategories = useMemo(() => {
    const set = new Set<string>([...DEFAULT_CATEGORIES, ...customCategories]);
    const source = isUnlocked ? vaultApps : publicApps;
    for (const app of source) {
      if (app.category.trim()) set.add(app.category.trim());
    }
    return Array.from(set);
  }, [isUnlocked, vaultApps, publicApps, customCategories]);

  async function handleSaveApp(data: {
    name: string;
    target_url: string;
    logo_type: LogoType;
    logo_value: string;
    category: string;
    is_favorite: boolean;
    username: string;
    password: string;
    notes: string;
  }) {
    const now = Date.now();
    let nextApps: AppItem[];

    if (editingApp) {
      nextApps = vaultApps.map((item) =>
        item.id === editingApp.id
          ? {
              ...item,
              name: data.name,
              target_url: data.target_url,
              logo_type: data.logo_type,
              logo_value: data.logo_value,
              category: data.category,
              is_favorite: data.is_favorite,
              credentials: {
                username: data.username,
                password: data.password,
                notes: data.notes,
              },
              updatedAt: now,
            }
          : item
      );
    } else {
      const maxOrder = vaultApps.reduce(
        (max, item) => Math.max(max, item.sort_order),
        -1
      );
      const newItem: AppItem = {
        id: crypto.randomUUID(),
        name: data.name,
        target_url: data.target_url,
        logo_type: data.logo_type,
        logo_value: data.logo_value,
        category: data.category,
        sort_order: maxOrder + 1,
        is_favorite: data.is_favorite,
        credentials: {
          username: data.username,
          password: data.password,
          notes: data.notes,
        },
        createdAt: now,
        updatedAt: now,
      };
      nextApps = [...vaultApps, newItem];
    }

    const nextCats = allCategories.includes(data.category)
      ? customCategories
      : [...customCategories, data.category];

    await persistEncryptedVault(nextApps, nextCats, settings);
    setVaultApps(nextApps);
    setCustomCategories(nextCats);
  }

  async function handleDeleteApp(id: string) {
    const nextApps = vaultApps
      .filter((a) => a.id !== id)
      .map((a, idx) => ({ ...a, sort_order: idx }));
    await persistEncryptedVault(nextApps, customCategories, settings);
    setVaultApps(nextApps);
  }

  async function handleToggleFavorite(app: AppItem) {
    const nextApps = vaultApps.map((item) =>
      item.id === app.id
        ? { ...item, is_favorite: !item.is_favorite, updatedAt: Date.now() }
        : item
    );
    await persistEncryptedVault(nextApps, customCategories, settings);
    setVaultApps(nextApps);
  }

  function handleLaunchPublicApp(app: PublicAppEntry) {
    const now = Date.now();
    const nextPublic = publicApps.map((item) =>
      item.id === app.id ? { ...item, lastUsedAt: now } : item
    );
    setPublicApps(nextPublic);
    savePublicApps(nextPublic, getPublicAppsSource());

    if (isUnlocked) {
      const nextVault = vaultApps.map((item) =>
        item.id === app.id ? { ...item, lastUsedAt: now } : item
      );
      setVaultApps(nextVault);
      persistEncryptedVault(nextVault, customCategories, settings).catch(() => {});
    } else if (
      firebaseUser &&
      (firebaseUser.isAnonymous || firebaseUser.emailVerified) &&
      !needsInviteRef.current
    ) {
      updatePublicAppLastUsedInFirestore(workspaceIdRef.current, app.id, now).catch(
        () => {}
      );
    }
  }

  async function handleUpdateSettings(partial: Partial<VaultSettings>) {
    const nextSettings = { ...settings, ...partial };
    setSettings(nextSettings);
    if (isUnlocked) {
      await persistEncryptedVault(vaultApps, customCategories, nextSettings);
    }
  }

  async function handleChangeMasterPassword(
    currentPassword: string,
    newPassword: string
  ) {
    if (!envelope || envelope.version !== 2) {
      throw new Error('ไม่พบไฟล์คลังข้อมูล');
    }
    const targetSlot =
      envelope.keySlots.find((s) => s.id === activeAdminId) ?? envelope.keySlots[0];
    if (!targetSlot) {
      throw new Error('ไม่พบบัญชีผู้ดูแลระบบที่ใช้งานอยู่');
    }

    let unwrappedDek: Uint8Array;
    try {
      unwrappedDek = await unwrapAdminSlot(
        targetSlot,
        currentPassword,
        envelope.iterations
      );
    } catch {
      throw new Error('รหัสผ่านปัจจุบันไม่ถูกต้อง');
    }

    const updatedSlot = await createAdminKeySlot({
      id: targetSlot.id,
      username: targetSlot.username,
      displayName: targetSlot.displayName,
      role: targetSlot.role,
      password: newPassword,
      dekBytes: unwrappedDek,
      createdAt: targetSlot.createdAt,
    });
    unwrappedDek.fill(0);

    const nextSlots = envelope.keySlots.map((s) =>
      s.id === targetSlot.id ? updatedSlot : s
    );
    await persistEncryptedVault(vaultApps, customCategories, settings, nextSlots);
  }

  async function handleUpdateSystemName(nextName: string) {
    const cleaned = saveSystemName(nextName);
    setSystemName(cleaned);
    const nextSettings: VaultSettings = { ...settings, systemName: cleaned };
    setSettings(nextSettings);
    if (isUnlocked) {
      await persistEncryptedVault(vaultApps, customCategories, nextSettings);
    }
    if (
      firebaseUser &&
      (firebaseUser.isAnonymous || firebaseUser.emailVerified) &&
      !needsInviteRef.current
    ) {
      setSyncStatus('syncing');
      try {
        await saveCloudSystemName(workspaceIdRef.current, cleaned);
        setSyncStatus('synced');
      } catch (err) {
        setSyncStatus(
          'error',
          err instanceof Error ? err.message : 'ซิงก์ชื่อระบบขึ้น Firebase ไม่สำเร็จ'
        );
      }
    }
  }

  async function handleManualCloudSync() {
    if (
      !firebaseUser ||
      (!firebaseUser.isAnonymous && !firebaseUser.emailVerified) ||
      needsInviteRef.current
    ) {
      return;
    }
    const targetUid = firebaseUser.uid;
    const wsId = workspaceIdRef.current;
    setSyncStatus('syncing');
    const runManual = async () => {
      try {
        await registerConnectedDevice(targetUid, wsId);
        await saveCloudSystemName(wsId, systemNameRef.current);
        await syncPublicAppsToFirestore(targetUid, wsId, publicAppsRef.current);
        const latestEnv = envelopeRef.current;
        if (latestEnv && latestEnv.version === 2) {
          lastLocalEnvelopeSigRef.current = getEnvelopeSignature(latestEnv);
          await saveEncryptedVaultToFirestore(targetUid, wsId, latestEnv);
        }
        setSyncStatus('synced');
      } catch (err) {
        const raw = err instanceof Error ? err.message : String(err);
        setSyncStatus(
          'error',
          raw.includes('Quota exceeded')
            ? 'โควตาการใช้งาน Firestore วันนี้เต็มแล้ว'
            : 'ซิงก์ข้อมูลขึ้น Firebase ไม่สำเร็จ'
        );
      }
    };
    const queued = cloudWriteQueueRef.current.then(runManual, runManual);
    cloudWriteQueueRef.current = queued;
    await queued;
  }

  async function handleRemoveDevice(deviceId: string) {
    if (
      !firebaseUser ||
      (!firebaseUser.isAnonymous && !firebaseUser.emailVerified) ||
      needsInviteRef.current
    ) {
      return;
    }
    await removeConnectedDevice(workspaceIdRef.current, deviceId);
  }

  async function handleCreateWorkspaceInvite() {
    if (!firebaseUser || (!firebaseUser.isAnonymous && !firebaseUser.emailVerified)) {
      throw new Error('กรุณาเชื่อมต่อซิงก์คลาวด์ก่อน');
    }
    const invite = await createWorkspaceInvite(
      firebaseUser.uid,
      workspaceIdRef.current
    );
    setWorkspaceInvites((prev) => [invite, ...prev]);
    return invite;
  }

  async function handleRevokeWorkspaceInvite(inviteId: string) {
    await revokeWorkspaceInvite(workspaceIdRef.current, inviteId);
    setWorkspaceInvites((prev) => prev.filter((item) => item.id !== inviteId));
  }

  async function handleRemoveWorkspaceMember(memberUid: string) {
    await removeWorkspaceMember(workspaceIdRef.current, memberUid);
    const updated = workspaceMembers.filter((m) => m.uid !== memberUid);
    setWorkspaceMembers(updated);
    if (isWorkspaceOwner && firebaseUser) {
      const nextUids = updated.map((m) => m.uid);
      if (nextUids.length > 0) {
        await propagateWorkspaceMembersToDocs(
          workspaceIdRef.current,
          nextUids,
          firebaseUser.uid
        );
      }
    }
  }

  async function handleJoinWorkspace(targetWsId: string, inviteCode: string) {
    if (!firebaseUser || (!firebaseUser.isAnonymous && !firebaseUser.emailVerified)) {
      throw new Error('กรุณาเชื่อมต่อซิงก์คลาวด์ก่อน');
    }
    const cleanWs = targetWsId.trim() || DEFAULT_SHARED_WORKSPACE_ID;
    await joinWorkspaceWithCode(
      firebaseUser.uid,
      cleanWs,
      inviteCode,
      getLocalDeviceIdentity().deviceName
    );
    setNeedsInvitePrompt(null);
    setInviteJoinError(null);
    setInviteCodeInput('');
    workspaceIdRef.current = cleanWs;
    setActiveWorkspaceId(cleanWs);
    setReconnectTick((t) => t + 1);
  }

  async function handleCreateOwnWorkspace() {
    if (!firebaseUser || (!firebaseUser.isAnonymous && !firebaseUser.emailVerified)) {
      return;
    }
    setIsJoiningInvite(true);
    setInviteJoinError(null);
    try {
      const res = await createPersonalSharedWorkspace(
        firebaseUser.uid,
        systemNameRef.current,
        Boolean(!firebaseUser.isAnonymous && firebaseUser.emailVerified)
      );
      setNeedsInvitePrompt(null);
      workspaceIdRef.current = res.workspaceId;
      setActiveWorkspaceId(res.workspaceId);
      setReconnectTick((t) => t + 1);
    } catch (err) {
      setInviteJoinError(
        err instanceof Error ? err.message : 'ไม่สามารถสร้างฐานข้อมูลส่วนตัวได้'
      );
    } finally {
      setIsJoiningInvite(false);
    }
  }

  async function handleQuickCloudAction() {
    if (!firebaseUser) {
      await connectWithoutGoogle();
      return;
    }
    if (isUnlocked) {
      setNavFilter({ type: 'system' });
      setShowAuthGate(false);
      setMobileMenuOpen(false);
    } else {
      setShowAuthGate(true);
      setMobileMenuOpen(false);
    }
  }

  async function handleAddAdmin(input: {
    username: string;
    displayName: string;
    role: AdminRole;
    password: string;
  }) {
    if (!envelope || envelope.version !== 2 || !dekRef.current) {
      throw new Error('เซสชันคลังรหัสยังไม่พร้อมใช้งาน');
    }
    const cleanUsername = input.username.trim();
    if (
      envelope.keySlots.some(
        (s) => s.username.toLowerCase() === cleanUsername.toLowerCase()
      )
    ) {
      throw new Error(`ชื่อผู้ใช้ "${cleanUsername}" ถูกใช้งานแล้ว`);
    }
    if (input.password.length < 8) {
      throw new Error('รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร');
    }

    const newSlot = await createAdminKeySlot({
      username: cleanUsername,
      displayName: input.displayName.trim() || cleanUsername,
      role: input.role,
      password: input.password,
      dekBytes: dekRef.current,
    });

    const nextSlots = [...envelope.keySlots, newSlot];
    await persistEncryptedVault(vaultApps, customCategories, settings, nextSlots);
  }

  async function handleUpdateAdmin(input: {
    id: string;
    username: string;
    displayName: string;
    role: AdminRole;
    newPassword?: string;
  }) {
    if (!envelope || envelope.version !== 2 || !dekRef.current) {
      throw new Error('เซสชันคลังรหัสยังไม่พร้อมใช้งาน');
    }
    const existing = envelope.keySlots.find((s) => s.id === input.id);
    if (!existing) {
      throw new Error('ไม่พบบัญชีผู้ดูแลระบบที่ต้องการแก้ไข');
    }
    const cleanUsername = input.username.trim();
    if (
      envelope.keySlots.some(
        (s) =>
          s.id !== input.id &&
          s.username.toLowerCase() === cleanUsername.toLowerCase()
      )
    ) {
      throw new Error(`ชื่อผู้ใช้ "${cleanUsername}" ถูกใช้งานแล้ว`);
    }

    let updatedSlot: AdminKeySlot;
    if (input.newPassword && input.newPassword.length > 0) {
      if (input.newPassword.length < 8) {
        throw new Error('รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร');
      }
      updatedSlot = await createAdminKeySlot({
        id: existing.id,
        username: cleanUsername,
        displayName: input.displayName.trim() || cleanUsername,
        role: input.role,
        password: input.newPassword,
        dekBytes: dekRef.current,
        createdAt: existing.createdAt,
      });
    } else {
      updatedSlot = {
        ...existing,
        username: cleanUsername,
        displayName: input.displayName.trim() || cleanUsername,
        role: input.role,
        updatedAt: Date.now(),
      };
    }

    const nextSlots = envelope.keySlots.map((s) =>
      s.id === input.id ? updatedSlot : s
    );
    await persistEncryptedVault(vaultApps, customCategories, settings, nextSlots);
  }

  async function handleDeleteAdmin(id: string) {
    if (!envelope || envelope.version !== 2) {
      throw new Error('เซสชันคลังรหัสยังไม่พร้อมใช้งาน');
    }
    if (id === activeAdminId) {
      throw new Error('ไม่สามารถลบบัญชี Admin ที่กำลังล็อกอินอยู่ได้');
    }
    if (envelope.keySlots.length <= 1) {
      throw new Error('ต้องมีผู้ดูแลระบบอย่างน้อย 1 บัญชี');
    }
    const nextSlots = envelope.keySlots.filter((s) => s.id !== id);
    await persistEncryptedVault(vaultApps, customCategories, settings, nextSlots);
  }

  async function handleCopyText(text: string, label: string, isSensitive: boolean) {
    try {
      await navigator.clipboard.writeText(text);
      setClipboardNotice({
        label,
        isSensitive,
        secondsLeft: isSensitive ? settings.clipboardClearSeconds : 4,
      });
    } catch {
      setClipboardNotice({
        label: 'เบราว์เซอร์ไม่อนุญาตการคัดลอกอัตโนมัติ',
        isSensitive: false,
        secondsLeft: 4,
      });
    }
  }

  async function handleDropReorder(targetId: string) {
    if (!draggedId || draggedId === targetId) {
      setDraggedId(null);
      setDragOverId(null);
      return;
    }

    const fromIndex = vaultApps.findIndex((a) => a.id === draggedId);
    const toIndex = vaultApps.findIndex((a) => a.id === targetId);
    if (fromIndex === -1 || toIndex === -1) return;

    const reordered = [...vaultApps];
    const [moved] = reordered.splice(fromIndex, 1);
    reordered.splice(toIndex, 0, moved);
    const normalized = reordered.map((item, idx) => ({ ...item, sort_order: idx }));

    setVaultApps(normalized);
    setDraggedId(null);
    setDragOverId(null);
    await persistEncryptedVault(normalized, customCategories, settings);
  }

  const filteredHomeApps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return publicApps;
    return publicApps.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.target_url.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
    );
  }, [publicApps, searchQuery]);

  const filteredVaultApps = useMemo(() => {
    let list = [...vaultApps];

    if (navFilter.type === 'favorites') {
      list = list.filter((a) => a.is_favorite);
    } else if (navFilter.type === 'recent') {
      list = list
        .filter((a) => Boolean(a.lastUsedAt))
        .sort((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0));
    } else if (navFilter.type === 'category') {
      list = list.filter((a) => a.category === navFilter.category);
    }

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          a.category.toLowerCase().includes(q) ||
          a.target_url.toLowerCase().includes(q) ||
          a.credentials.username.toLowerCase().includes(q)
      );
    }

    return list;
  }, [vaultApps, navFilter, searchQuery]);

  async function handleMoveApp(appId: string, direction: 'up' | 'down') {
    const visibleIndex = filteredVaultApps.findIndex((a) => a.id === appId);
    if (visibleIndex === -1) return;
    const neighborIndex = direction === 'up' ? visibleIndex - 1 : visibleIndex + 1;
    if (neighborIndex < 0 || neighborIndex >= filteredVaultApps.length) return;

    const neighborId = filteredVaultApps[neighborIndex].id;
    const fromIndex = vaultApps.findIndex((a) => a.id === appId);
    const toIndex = vaultApps.findIndex((a) => a.id === neighborId);
    if (fromIndex === -1 || toIndex === -1) return;

    const reordered = [...vaultApps];
    const [moved] = reordered.splice(fromIndex, 1);
    reordered.splice(toIndex, 0, moved);
    const normalized = reordered.map((item, idx) => ({ ...item, sort_order: idx }));

    setVaultApps(normalized);
    await persistEncryptedVault(normalized, customCategories, settings);
  }

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const app of vaultApps) {
      counts.set(app.category, (counts.get(app.category) ?? 0) + 1);
    }
    return counts;
  }, [vaultApps]);

  const vaultAdmins = useMemo(() => getEnvelopeAdmins(envelope), [envelope]);

  const adminListWithMeta = useMemo(() => {
    if (envelope?.version === 2) {
      return envelope.keySlots.map((slot) => ({
        id: slot.id,
        username: slot.username,
        displayName: slot.displayName,
        role: slot.role,
        createdAt: slot.createdAt,
        updatedAt: slot.updatedAt,
      }));
    }
    return [];
  }, [envelope]);

  const activeTitle =
    showAuthGate && !isUnlocked
      ? 'เข้าสู่ระบบคลังรหัส'
      : navFilter.type === 'home'
        ? 'หน้าหลัก'
        : navFilter.type === 'all'
          ? 'แอปทั้งหมด'
          : navFilter.type === 'favorites'
            ? 'รายการโปรด'
            : navFilter.type === 'recent'
              ? 'เปิดใช้งานล่าสุด'
              : navFilter.type === 'system'
                ? 'ตั้งค่าระบบ'
                : navFilter.category;

  const showLockGate = !isUnlocked && (showAuthGate || navFilter.type !== 'home');

  function handleProtectedAction(action: 'add' | 'settings') {
    if (isUnlocked) {
      if (action === 'add') {
        setEditingApp(null);
        setFormModalOpen(true);
      } else {
        setSettingsModalOpen(true);
      }
      return;
    }
    pendingActionRef.current = action;
    setShowAuthGate(true);
    setMobileMenuOpen(false);
  }

  return (
    <div className="kawaii-bg relative min-h-screen text-[#334155] dark:text-slate-100 flex flex-col overflow-x-hidden">
      {/* Subtle cute school sky decorations (non-interactive background layer) */}
      <div
        aria-hidden="true"
        className="pointer-events-none select-none fixed inset-0 overflow-hidden z-0 opacity-70 dark:opacity-20"
      >
        {/* Smiling Sun top-right */}
        <svg
          className="absolute -top-6 right-8 w-28 h-28 hidden sm:block animate-float-soft"
          viewBox="0 0 120 120"
          fill="none"
        >
          <circle cx="60" cy="60" r="28" fill="#FFE69A" />
          <circle cx="60" cy="60" r="36" stroke="#FFE69A" strokeWidth="4" strokeDasharray="8 10" />
          <circle cx="51" cy="56" r="2.5" fill="#92400E" />
          <circle cx="69" cy="56" r="2.5" fill="#92400E" />
          <path d="M53 65c2.5 3.5 11.5 3.5 14 0" stroke="#92400E" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="46" cy="63" r="3.5" fill="#FFBFD3" fillOpacity="0.85" />
          <circle cx="74" cy="63" r="3.5" fill="#FFBFD3" fillOpacity="0.85" />
        </svg>
        {/* Soft cloud left */}
        <svg
          className="absolute top-28 -left-6 w-36 h-20 hidden md:block"
          viewBox="0 0 140 80"
          fill="none"
        >
          <path
            d="M24 62h88c11 0 20-8.5 20-19s-9-19-20-19c-2.5 0-4.9.4-7.1 1.2C100.5 13 89.2 5 76 5c-15.5 0-28.4 11.3-30.8 26.2C42.9 30.4 40.5 30 38 30c-12.1 0-22 9-22 20 0 6.6 3.2 12 8 12z"
            fill="#FFFFFF"
            fillOpacity="0.8"
          />
        </svg>
        {/* Soft cloud bottom-right */}
        <svg
          className="absolute bottom-10 -right-8 w-44 h-24 hidden lg:block"
          viewBox="0 0 140 80"
          fill="none"
        >
          <path
            d="M24 62h88c11 0 20-8.5 20-19s-9-19-20-19c-2.5 0-4.9.4-7.1 1.2C100.5 13 89.2 5 76 5c-15.5 0-28.4 11.3-30.8 26.2C42.9 30.4 40.5 30 38 30c-12.1 0-22 9-22 20 0 6.6 3.2 12 8 12z"
            fill="#FFFFFF"
            fillOpacity="0.72"
          />
        </svg>
      </div>

      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-[#172033]/90 backdrop-blur-md border-b-2 border-[#A7D8F5]/65 dark:border-sky-900/60 shadow-[0_4px_20px_-10px_rgba(101,199,247,0.3)]">
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 h-16 flex items-center justify-between gap-3 sm:gap-5">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => {
              setNavFilter({ type: 'home' });
              setShowAuthGate(false);
              setMobileMenuOpen(false);
            }}
            title={systemName}
            className="inline-flex items-center gap-2.5 text-base sm:text-lg font-semibold tracking-tight text-[#334155] dark:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer min-w-0"
          >
            <span
              aria-hidden="true"
              className="w-9 h-9 rounded-[12px] bg-gradient-to-br from-[#65C7F7] via-[#A7D8F5] to-[#B8E8CE] text-white flex items-center justify-center shadow-sm shadow-[#65C7F7]/35 shrink-0 border-2 border-white dark:border-slate-700"
            >
              <KeyRound className="w-4 h-4 drop-shadow-2xs" />
            </span>
            <span className="max-w-[160px] sm:max-w-[230px] truncate">{systemName}</span>
          </button>

          {/* Zone 2: Top Navigation Links */}
          <nav
            aria-label="เมนูหลัก"
            className={`${isUnlocked ? 'hidden xl:flex' : 'hidden md:flex'} items-center gap-2 text-sm font-medium`}
          >
            <button
              type="button"
              onClick={() => {
                setNavFilter({ type: 'home' });
                setShowAuthGate(false);
              }}
              className={`inline-flex items-center gap-1.5 h-10 px-3.5 rounded-[14px] transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                navFilter.type === 'home' && !showAuthGate
                  ? 'bg-[#A7D8F5]/40 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200 font-semibold border border-[#65C7F7]/60'
                  : 'text-[#334155] dark:text-slate-300 hover:bg-[#A7D8F5]/20 dark:hover:bg-slate-800/70'
              }`}
            >
              <Home className="w-4 h-4 shrink-0" />
              <span>หน้าหลัก</span>
            </button>

            {isUnlocked && (
              <>
                <button
                  type="button"
                  onClick={() => setNavFilter({ type: 'all' })}
                  className={`inline-flex items-center gap-1.5 h-10 px-3.5 rounded-[14px] transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    navFilter.type === 'all' || navFilter.type === 'category'
                      ? 'bg-[#A7D8F5]/40 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200 font-semibold border border-[#65C7F7]/60'
                      : 'text-[#334155] dark:text-slate-300 hover:bg-[#A7D8F5]/20 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <LayoutGrid className="w-4 h-4 shrink-0" />
                  <span>แอปทั้งหมด</span>
                </button>

                <button
                  type="button"
                  onClick={() => setNavFilter({ type: 'favorites' })}
                  className={`inline-flex items-center gap-1.5 h-10 px-3.5 rounded-[14px] transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    navFilter.type === 'favorites'
                      ? 'bg-[#FFE69A]/55 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200 font-semibold border border-[#FFE69A]'
                      : 'text-[#334155] dark:text-slate-300 hover:bg-[#FFE69A]/25 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <Star className="w-4 h-4 shrink-0" />
                  <span>รายการโปรด</span>
                </button>

                <button
                  type="button"
                  onClick={() => setNavFilter({ type: 'recent' })}
                  className={`inline-flex items-center gap-1.5 h-10 px-3.5 rounded-[14px] transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    navFilter.type === 'recent'
                      ? 'bg-[#B8E8CE]/55 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200 font-semibold border border-[#B8E8CE]'
                      : 'text-[#334155] dark:text-slate-300 hover:bg-[#B8E8CE]/25 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <Clock className="w-4 h-4 shrink-0" />
                  <span>ใช้งานล่าสุด</span>
                </button>

                <button
                  type="button"
                  onClick={() => setNavFilter({ type: 'system' })}
                  className={`inline-flex items-center gap-1.5 h-10 px-3.5 rounded-[14px] transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    navFilter.type === 'system'
                      ? 'bg-[#D8C9FF]/55 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200 font-semibold border border-[#D8C9FF]'
                      : 'text-[#334155] dark:text-slate-300 hover:bg-[#D8C9FF]/25 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <SlidersHorizontal className="w-4 h-4 shrink-0" />
                  <span>ตั้งค่าระบบ</span>
                </button>
              </>
            )}
          </nav>

          {/* Zone 3: Cloud Sync + Theme Toggle + Vault Auth Action */}
          <div className={`${isUnlocked ? 'hidden xl:flex' : 'hidden md:flex'} items-center gap-2 shrink-0`}>
            <button
              type="button"
              onClick={handleQuickCloudAction}
              title="เชื่อมต่อทุกอุปกรณ์แบบ Real-time (Firebase)"
              className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-[14px] border-2 border-[#A7D8F5] dark:border-sky-800/70 bg-[#EBF7FE] dark:bg-sky-950/40 text-xs font-medium text-sky-800 dark:text-sky-200 hover:bg-[#D8F0FD] dark:hover:bg-sky-900/60 hover:-translate-y-0.5 cursor-pointer whitespace-nowrap shrink-0 transition-all"
            >
              <Cloud className="w-4 h-4 text-[#0284C7] dark:text-sky-300" />
              <span>{firebaseUser ? 'ซิงก์ทุกเครื่อง' : 'เชื่อมต่อทุกเครื่อง'}</span>
            </button>

            {isUnlocked && (
              <button
                type="button"
                onClick={() => handleProtectedAction('settings')}
                className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-[14px] border-2 border-[#B8E8CE] dark:border-emerald-800/70 bg-[#ECFBF3] dark:bg-emerald-950/40 text-xs font-medium text-emerald-800 dark:text-emerald-200 hover:bg-[#D8F5E5] dark:hover:bg-emerald-900/60 hover:-translate-y-0.5 cursor-pointer whitespace-nowrap shrink-0 transition-all"
              >
                <Settings className="w-4 h-4" />
                <span>ความปลอดภัย</span>
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                handleUpdateSettings({
                  theme: settings.theme === 'dark' ? 'light' : 'dark',
                })
              }
              className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-[14px] border-2 border-[#FFE69A] dark:border-slate-700 bg-[#FFF9E6] dark:bg-slate-800/80 text-xs font-medium text-amber-800 dark:text-slate-200 hover:bg-[#FFF0C2] dark:hover:bg-slate-700 hover:-translate-y-0.5 cursor-pointer whitespace-nowrap shrink-0 transition-all"
            >
              {settings.theme === 'dark' ? (
                <>
                  <Sun className="w-4 h-4 text-amber-400" />
                  <span>โหมดสว่าง</span>
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 text-violet-500" />
                  <span>โหมดมืด</span>
                </>
              )}
            </button>

            {isUnlocked ? (
              <button
                type="button"
                onClick={lockVault}
                title="ล็อกคลังทันที (⌘L / Ctrl+L)"
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-[14px] bg-[#334155] hover:bg-slate-700 dark:bg-[#A7D8F5] dark:hover:bg-[#65C7F7] text-white dark:text-slate-900 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-all hover:-translate-y-0.5 shadow-sm"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>
                  ล็อกคลัง
                  {idleSecondsLeft !== null
                    ? ` (${Math.floor(idleSecondsLeft / 60)}:${String(idleSecondsLeft % 60).padStart(2, '0')})`
                    : ''}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowAuthGate(true)}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-[14px] bg-gradient-to-r from-[#38BDF8] to-[#65C7F7] hover:from-[#0EA5E9] hover:to-[#38BDF8] text-white text-xs font-medium shadow-md shadow-[#65C7F7]/35 cursor-pointer whitespace-nowrap shrink-0 transition-all hover:-translate-y-0.5"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>สำหรับครู / แอดมิน</span>
              </button>
            )}
          </div>

          {/* Mobile & Tablet Menu Toggle */}
          <div className={`flex ${isUnlocked ? 'xl:hidden' : 'md:hidden'} items-center gap-2 shrink-0`}>
            <button
              type="button"
              onClick={() =>
                handleUpdateSettings({
                  theme: settings.theme === 'dark' ? 'light' : 'dark',
                })
              }
              aria-label={settings.theme === 'dark' ? 'โหมดสว่าง' : 'โหมดมืด'}
              className="w-11 h-11 rounded-[14px] border-2 border-[#FFE69A] dark:border-slate-700 bg-[#FFF9E6] dark:bg-slate-800/80 flex items-center justify-center text-amber-700 dark:text-slate-200 cursor-pointer"
            >
              {settings.theme === 'dark' ? (
                <Sun className="w-5 h-5 text-amber-400" />
              ) : (
                <Moon className="w-5 h-5 text-violet-500" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'ปิดเมนู' : 'เปิดเมนู'}
              className="w-11 h-11 rounded-[14px] border-2 border-[#A7D8F5] dark:border-slate-700 bg-[#EBF7FE] dark:bg-slate-800 flex items-center justify-center text-sky-800 dark:text-slate-200 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile & Tablet Dropdown Menu */}
        {mobileMenuOpen && (
          <div className={`${isUnlocked ? 'xl:hidden' : 'md:hidden'} border-t-2 border-[#A7D8F5]/50 dark:border-slate-800 bg-white/95 dark:bg-[#172033] px-3.5 sm:px-6 py-3 space-y-2 max-h-[calc(100dvh-4rem)] overflow-y-auto`}>
            <button
              type="button"
              onClick={() => {
                setNavFilter({ type: 'home' });
                setShowAuthGate(false);
                setMobileMenuOpen(false);
              }}
              className={`w-full min-h-[46px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-[14px] text-sm font-medium ${
                navFilter.type === 'home' && !showAuthGate
                  ? 'bg-[#A7D8F5]/40 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200 border border-[#65C7F7]/60'
                  : 'text-[#334155] dark:text-slate-200'
              }`}
            >
              <Home className="w-4 h-4" />
              <span>หน้าหลัก</span>
            </button>

            {isUnlocked ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setNavFilter({ type: 'all' });
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full min-h-[46px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-[14px] text-sm font-medium ${
                    navFilter.type === 'all' || navFilter.type === 'category'
                      ? 'bg-[#A7D8F5]/40 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200 border border-[#65C7F7]/60'
                      : 'text-[#334155] dark:text-slate-200'
                  }`}
                >
                  <LayoutGrid className="w-4 h-4" />
                  <span>แอปทั้งหมด ({vaultApps.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNavFilter({ type: 'favorites' });
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full min-h-[46px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-[14px] text-sm font-medium ${
                    navFilter.type === 'favorites'
                      ? 'bg-[#FFE69A]/50 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200 border border-[#FFE69A]'
                      : 'text-[#334155] dark:text-slate-200'
                  }`}
                >
                  <Star className="w-4 h-4" />
                  <span>รายการโปรด</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNavFilter({ type: 'recent' });
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full min-h-[46px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-[14px] text-sm font-medium ${
                    navFilter.type === 'recent'
                      ? 'bg-[#B8E8CE]/50 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200 border border-[#B8E8CE]'
                      : 'text-[#334155] dark:text-slate-200'
                  }`}
                >
                  <Clock className="w-4 h-4" />
                  <span>ใช้งานล่าสุด</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNavFilter({ type: 'system' });
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full min-h-[46px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-[14px] text-sm font-medium ${
                    navFilter.type === 'system'
                      ? 'bg-[#D8C9FF]/55 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200 border border-[#D8C9FF]'
                      : 'text-[#334155] dark:text-slate-200'
                  }`}
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  <span>ตั้งค่าระบบ</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    handleProtectedAction('settings');
                  }}
                  className="w-full min-h-[46px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-[14px] text-sm font-medium text-[#334155] dark:text-slate-200"
                >
                  <Settings className="w-4 h-4" />
                  <span>ความปลอดภัย</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    lockVault();
                    setMobileMenuOpen(false);
                  }}
                  className="w-full min-h-[46px] flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-[14px] bg-[#334155] dark:bg-[#A7D8F5] text-white dark:text-slate-900 text-sm font-medium mt-1"
                >
                  <Lock className="w-4 h-4" />
                  <span>
                    ล็อกคลังทันที
                    {idleSecondsLeft !== null
                      ? ` (${Math.floor(idleSecondsLeft / 60)}:${String(idleSecondsLeft % 60).padStart(2, '0')})`
                      : ''}
                  </span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setShowAuthGate(true);
                  setMobileMenuOpen(false);
                }}
                className="w-full min-h-[48px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-[14px] bg-gradient-to-r from-[#38BDF8] to-[#65C7F7] text-white text-sm font-medium mt-1 shadow-md shadow-[#65C7F7]/30"
              >
                <KeyRound className="w-4 h-4" />
                <span>สำหรับครู / แอดมิน</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleQuickCloudAction}
              className="w-full min-h-[46px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-[14px] text-sm font-medium text-sky-800 dark:text-sky-200 bg-[#EBF7FE] dark:bg-sky-950/40"
            >
              <Cloud className="w-4 h-4" />
              <span>
                {firebaseUser
                  ? 'ซิงก์ทุกเครื่องแบบ Real-time'
                  : 'เชื่อมต่อทุกเครื่อง (Firebase)'}
              </span>
            </button>
          </div>
        )}
      </header>

      {/* Main Content Viewport */}
      <main className="relative z-10 flex-1 px-3.5 py-5 sm:p-6 pb-[max(2rem,env(safe-area-inset-bottom))] max-w-7xl w-full mx-auto space-y-5">
        {!showLockGate && navFilter.type !== 'system' && (authError || syncError) && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/90 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-700 dark:text-rose-300"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-2 min-w-0">
                <p className={unauthorizedDomain || anonymousAuthDisabled ? 'leading-relaxed' : 'truncate'}>
                  {authError || syncError}
                </p>
                {anonymousAuthDisabled && (
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={`https://console.firebase.google.com/project/${projectId}/authentication/providers`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white font-semibold"
                    >
                      <span>เปิด Firebase Console → เปิดใช้งาน Anonymous</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <button
                      type="button"
                      disabled={isSigningIn}
                      onClick={() => void connectWithoutGoogle()}
                      className="px-2.5 py-1 rounded-md border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-200 font-semibold hover:bg-rose-100/60 cursor-pointer disabled:opacity-60"
                    >
                      ลองเชื่อมต่อใหม่
                    </button>
                  </div>
                )}
                {unauthorizedDomain && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyText(
                          unauthorizedDomain,
                          `คัดลอกโดเมน ${unauthorizedDomain} แล้ว`,
                          false
                        )
                      }
                      className="px-2.5 py-1 rounded-md border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-200 font-mono hover:bg-rose-100/60 cursor-pointer"
                    >
                      คัดลอกโดเมน: {unauthorizedDomain}
                    </button>
                    <a
                      href={`https://console.firebase.google.com/project/${projectId}/authentication/settings`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white font-semibold"
                    >
                      <span>เปิด Firebase Console → Authorized domains</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => void signInWithGoogle()}
                      className="px-2.5 py-1 rounded-md border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-200 font-semibold hover:bg-rose-100/60 cursor-pointer"
                    >
                      ลองเชื่อมต่อใหม่
                    </button>
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                clearAuthError();
                setSyncStatus('idle', null);
              }}
              aria-label="ปิดการแจ้งเตือน"
              className="text-rose-600 dark:text-rose-400 hover:opacity-75 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {authReady &&
          !firebaseUser &&
          !isSigningIn &&
          !anonymousAuthDisabled &&
          !showLockGate &&
          navFilter.type === 'home' && (
            <section className="bg-white/95 dark:bg-[#1a243b]/95 border-2 border-[#A7D8F5] dark:border-sky-800/70 rounded-[20px] p-4 sm:p-5 shadow-pastel flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-[14px] bg-[#EBF7FE] dark:bg-sky-950/60 text-[#0284C7] dark:text-sky-300 flex items-center justify-center shrink-0">
                  <Cloud className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-[#334155] dark:text-slate-100">
                    เชื่อมต่อรายการแอปให้เหมือนกันทุกเครื่อง
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                    กดปุ่มนี้เพื่อดึงรายการแอปการเรียนรู้ล่าสุดจากคลาวด์ได้ทันที ไม่ต้องล็อกอิน Google
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void connectWithoutGoogle()}
                className="h-11 sm:h-10 px-4 rounded-[14px] bg-gradient-to-r from-[#38BDF8] to-[#65C7F7] hover:from-[#0EA5E9] hover:to-[#38BDF8] text-white text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 shadow-sm shadow-[#65C7F7]/40 transition-all hover:-translate-y-0.5"
              >
                เชื่อมต่อซิงก์อัตโนมัติ
              </button>
            </section>
          )}

        {firebaseUser && needsInvitePrompt && (
          <section className="bg-white/95 dark:bg-[#1a243b]/95 border-2 border-[#A7D8F5] dark:border-sky-800/70 rounded-[20px] p-4 sm:p-5 shadow-pastel space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-[14px] bg-[#EBF7FE] dark:bg-sky-950/60 text-[#0284C7] dark:text-sky-300 flex items-center justify-center shrink-0">
                  <Cloud className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-[#334155] dark:text-slate-100">
                    พบฐานข้อมูลกลางแล้ว — เชื่อมต่อเครื่องนี้เข้าด้วยกัน
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                    เปิดลิงก์เชิญจากเครื่องหลัก หรือวางลิงก์/รหัสเชื่อมต่อ (KV-XXXX-XXXX-XXXX) เพื่อซิงก์รายการแอปให้เหมือนกันทุกเครื่อง
                  </p>
                </div>
              </div>
            </div>

            {inviteJoinError && (
              <p className="text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 rounded-[12px] px-3 py-2">
                {inviteJoinError}
              </p>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setInviteJoinError(null);
                const parsed = parseWorkspaceInviteInput(
                  inviteCodeInput,
                  inviteWsInput || needsInvitePrompt.workspaceId
                );
                if (!parsed.inviteCode) {
                  setInviteJoinError('กรุณาวางลิงก์เชิญ หรือกรอกรหัสเชื่อมต่อ');
                  return;
                }
                setIsJoiningInvite(true);
                try {
                  await handleJoinWorkspace(parsed.workspaceId, parsed.inviteCode);
                } catch (err) {
                  setInviteJoinError(
                    err instanceof Error ? err.message : 'ไม่สามารถเชื่อมต่อฐานข้อมูลร่วมได้'
                  );
                } finally {
                  setIsJoiningInvite(false);
                }
              }}
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
            >
              <input
                type="text"
                value={inviteCodeInput}
                onChange={(e) => setInviteCodeInput(e.target.value)}
                placeholder="วางลิงก์เชิญ หรือกรอกรหัส KV-XXXX-XXXX-XXXX"
                required
                className="flex-1 h-11 sm:h-10 px-3.5 rounded-[12px] border-2 border-[#A7D8F5]/80 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono text-[#334155] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#65C7F7]"
              />
              <button
                type="submit"
                disabled={isJoiningInvite || !inviteCodeInput.trim()}
                className="h-11 sm:h-10 px-4 rounded-[14px] bg-gradient-to-r from-[#38BDF8] to-[#65C7F7] hover:from-[#0EA5E9] hover:to-[#38BDF8] disabled:opacity-50 text-white text-xs font-medium cursor-pointer whitespace-nowrap transition-all"
              >
                {isJoiningInvite ? 'กำลังเชื่อมต่อ...' : 'เชื่อมต่อฐานข้อมูลร่วม'}
              </button>
              <button
                type="button"
                disabled={isJoiningInvite}
                onClick={handleCreateOwnWorkspace}
                className="h-11 sm:h-10 px-4 rounded-[14px] border-2 border-slate-200 dark:border-slate-700 text-xs font-medium text-[#334155] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                สร้างฐานข้อมูลใหม่แทน
              </button>
            </form>
          </section>
        )}

        {/* Friendly Primary School Welcome Hero on Home View */}
        {!showLockGate && navFilter.type === 'home' && (
          <section className="relative overflow-hidden rounded-[20px] border-2 border-[#A7D8F5] dark:border-sky-800/70 bg-gradient-to-br from-[#EBF7FE] via-[#FFFCF4] to-[#FFF0F5] dark:from-[#192844] dark:via-[#172033] dark:to-[#241f3a] p-5 sm:p-7 shadow-pastel">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-10 -left-10 w-36 h-36 rounded-full bg-[#FFE69A]/45 dark:bg-amber-400/10 blur-2xl"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-10 right-1/3 w-40 h-40 rounded-full bg-[#B8E8CE]/45 dark:bg-emerald-400/10 blur-2xl"
            />

            <div className="relative grid grid-cols-1 md:grid-cols-[1.2fr_1fr] gap-5 sm:gap-7 items-center">
              <div className="space-y-3.5 text-center md:text-left">
                <div className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-700 dark:text-sky-300">
                  <Sparkles className="w-4 h-4 text-amber-500" />
                  <span>โรงเรียนบ้านยะบะ (อุปการวิทยา)</span>
                </div>

                <h1 className="text-2xl sm:text-3xl font-semibold leading-snug text-[#334155] dark:text-white tracking-tight">
                  สวัสดีนักเรียน! <span className="text-[#0284C7] dark:text-[#65C7F7]">เลือกแอปการเรียนรู้</span> ของเราได้เลย
                </h1>

                <p className="text-sm sm:text-[15px] text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl mx-auto md:mx-0">
                  กดที่ไอคอนการ์ดด้านล่างเพื่อเข้าใช้งานบทเรียนและเว็บไซต์โรงเรียนได้ง่ายๆ หรือพิมพ์ชื่อแอปในช่องค้นหาด้านล่างนะ
                </p>

                <div className="pt-1 flex flex-wrap items-center justify-center md:justify-start gap-2.5">
                  <button
                    type="button"
                    onClick={() => searchInputRef.current?.focus()}
                    className="inline-flex items-center gap-2 h-11 px-5 rounded-[14px] bg-gradient-to-r from-[#38BDF8] to-[#65C7F7] hover:from-[#0EA5E9] hover:to-[#38BDF8] text-white text-sm font-medium shadow-md shadow-[#65C7F7]/35 cursor-pointer whitespace-nowrap transition-all hover:-translate-y-0.5 active:scale-[0.98]"
                  >
                    <Search className="w-4 h-4" />
                    <span>ค้นหาแอปของฉัน</span>
                  </button>

                  {isUnlocked ? (
                    <button
                      type="button"
                      onClick={() => handleProtectedAction('add')}
                      className="inline-flex items-center gap-2 h-11 px-5 rounded-[14px] border-2 border-[#B8E8CE] bg-[#ECFBF3] hover:bg-[#D8F5E5] dark:bg-emerald-950/50 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 text-sm font-medium cursor-pointer whitespace-nowrap transition-all hover:-translate-y-0.5"
                    >
                      <Plus className="w-4 h-4" />
                      <span>เพิ่มแอปใหม่</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowAuthGate(true)}
                      className="inline-flex items-center gap-2 h-11 px-5 rounded-[14px] border-2 border-[#D8C9FF] bg-white/90 hover:bg-[#F3EEFF] dark:bg-slate-800/80 dark:border-violet-700 text-violet-700 dark:text-violet-200 text-sm font-medium cursor-pointer whitespace-nowrap transition-all hover:-translate-y-0.5"
                    >
                      <KeyRound className="w-4 h-4" />
                      <span>เข้าสู่คลังรหัสครู</span>
                    </button>
                  )}

                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums pl-1">
                    พร้อมใช้งาน {publicApps.length} แอป
                  </span>
                </div>
              </div>

              <div className="relative mx-auto w-full max-w-[380px] md:max-w-none">
                <div className="rounded-[20px] overflow-hidden border-4 border-white dark:border-slate-700/90 shadow-pastel bg-gradient-to-br from-[#A7D8F5]/40 to-[#FFE69A]/40 aspect-[16/9]">
                  <img
                    src={heroBannerImg}
                    alt="นักเรียนประถมศึกษาโรงเรียนบ้านยะบะ (อุปการวิทยา) กำลังเรียนรู้ด้วยความสนุกสนาน"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Workspace Sub-Toolbar */}
        {!showLockGate && navFilter.type === 'system' && (
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-lg font-semibold text-[#334155] dark:text-slate-100">
              <span>ตั้งค่าระบบ</span>
              <span className="text-[#A7D8F5] dark:text-sky-700" aria-hidden="true">
                /
              </span>
              <span className="text-sm font-medium text-sky-700 dark:text-sky-300">
                ชื่อระบบ &amp; ผู้ดูแล ({adminListWithMeta.length} บัญชี)
              </span>
            </div>
          </div>
        )}

        {!showLockGate && navFilter.type !== 'system' && (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white/85 dark:bg-[#172033]/85 border-2 border-[#A7D8F5]/60 dark:border-sky-900/50 rounded-[20px] px-4 py-3.5 shadow-xs">
            <div className="flex flex-wrap items-center gap-3 min-w-0">
              <div className="flex items-center gap-2 text-base sm:text-lg font-semibold text-[#334155] dark:text-slate-100">
                <span>
                  {navFilter.type === 'home' ? 'แอปการเรียนรู้ทั้งหมด' : activeTitle}
                </span>
                <span className="text-xs font-mono tabular-nums font-medium text-sky-700 dark:text-sky-300">
                  ({navFilter.type === 'home'
                    ? filteredHomeApps.length
                    : filteredVaultApps.length}{' '}
                  แอป)
                </span>
              </div>

              {isUnlocked && navFilter.type !== 'home' && (
                <select
                  aria-label="กรองตามหมวดหมู่"
                  value={navFilter.type === 'category' ? navFilter.category : ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) {
                      setNavFilter({ type: 'all' });
                    } else {
                      setNavFilter({ type: 'category', category: val });
                    }
                  }}
                  className="h-11 sm:h-10 w-full sm:w-auto px-3.5 rounded-[12px] border-2 border-[#A7D8F5]/80 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-[#334155] dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#65C7F7]"
                >
                  <option value="">ทุกหมวดหมู่ ({vaultApps.length})</option>
                  {allCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat} ({categoryCounts.get(cat) ?? 0})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex items-center gap-2 sm:gap-2.5 w-full sm:w-auto justify-end">
              <div className="relative flex-1 min-w-0 sm:w-72">
                <Search className="w-4 h-4 text-[#0284C7] dark:text-sky-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    navFilter.type === 'home'
                      ? 'ค้นหาแอปของฉัน...'
                      : 'ค้นหาแอป, ลิงก์, อีเมล...'
                  }
                  className="w-full h-11 sm:h-10 pl-10 pr-3.5 rounded-[12px] border-2 border-[#A7D8F5]/85 dark:border-slate-700 bg-[#FFFCF4] dark:bg-slate-900 text-sm text-[#334155] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#65C7F7] focus:border-[#65C7F7]"
                />
              </div>

              {isUnlocked && navFilter.type !== 'home' && (
                <div className="hidden md:flex items-center p-1 rounded-[12px] bg-[#EBF7FE] dark:bg-slate-800/90 border border-[#A7D8F5]/70 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => handleUpdateSettings({ viewMode: 'grid' })}
                    aria-label="มุมมองการ์ด"
                    className={`w-9 h-8 rounded-[9px] flex items-center justify-center cursor-pointer transition-colors ${
                      settings.viewMode === 'grid'
                        ? 'bg-white dark:bg-slate-900 text-[#0284C7] dark:text-sky-300 shadow-xs'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                    }`}
                  >
                    <LayoutGrid className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleUpdateSettings({ viewMode: 'table' })}
                    aria-label="มุมมองตาราง"
                    className={`w-9 h-8 rounded-[9px] flex items-center justify-center cursor-pointer transition-colors ${
                      settings.viewMode === 'table'
                        ? 'bg-white dark:bg-slate-900 text-[#0284C7] dark:text-sky-300 shadow-xs'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                    }`}
                  >
                    <List className="w-4 h-4" />
                  </button>
                </div>
              )}

              {isUnlocked && (
                <button
                  type="button"
                  onClick={() => handleProtectedAction('add')}
                  className="inline-flex items-center gap-1.5 h-11 sm:h-10 px-4 rounded-[14px] bg-gradient-to-r from-[#38BDF8] to-[#65C7F7] hover:from-[#0EA5E9] hover:to-[#38BDF8] text-white text-sm font-medium shadow-sm shadow-[#65C7F7]/35 cursor-pointer whitespace-nowrap shrink-0 transition-all hover:-translate-y-0.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>เพิ่มแอปใหม่</span>
                </button>
              )}
            </div>
          </div>
        )}
          {showLockGate ? (
            <VaultGatePanel
              hasExistingVault={envelope !== null}
              admins={vaultAdmins}
              targetMenuTitle="คลังจัดการและรหัสผ่าน"
              onCreateVault={handleCreateVault}
              onUnlockVault={handleUnlockVault}
              onImportEnvelope={handleImportEnvelope}
              onResetVault={handleResetVault}
              onBackToHome={() => {
                pendingActionRef.current = null;
                setShowAuthGate(false);
                setNavFilter({ type: 'home' });
              }}
              lastUpdatedAt={envelope?.updatedAt}
            />
          ) : navFilter.type === 'system' ? (
            <SystemSettingsView
              systemName={systemName}
              admins={adminListWithMeta}
              activeAdminId={activeAdminId}
              onUpdateSystemName={handleUpdateSystemName}
              onAddAdmin={handleAddAdmin}
              onUpdateAdmin={handleUpdateAdmin}
              onDeleteAdmin={handleDeleteAdmin}
              onOpenSecurityModal={() => setSettingsModalOpen(true)}
              onSyncNow={handleManualCloudSync}
              connectedDevices={connectedDevices}
              currentDeviceId={currentDeviceId}
              onRemoveDevice={handleRemoveDevice}
              workspaceId={activeWorkspaceId}
              isWorkspaceOwner={isWorkspaceOwner}
              workspaceInvites={workspaceInvites}
              workspaceMembers={workspaceMembers}
              onCreateWorkspaceInvite={handleCreateWorkspaceInvite}
              onRevokeWorkspaceInvite={handleRevokeWorkspaceInvite}
              onRemoveWorkspaceMember={handleRemoveWorkspaceMember}
              onJoinWorkspace={handleJoinWorkspace}
            />
          ) : navFilter.type === 'home' ? (
            filteredHomeApps.length === 0 ? (
              <div className="bg-white/95 dark:bg-[#172033]/95 border-2 border-[#A7D8F5] dark:border-sky-800/60 rounded-[20px] p-8 sm:p-10 text-center max-w-md mx-auto mt-4 shadow-pastel">
                <div className="w-28 h-28 mx-auto mb-4 rounded-[20px] overflow-hidden border-4 border-[#FFE69A]/70 bg-[#FFF9E6] shadow-xs">
                  <img
                    src={schoolSuppliesImg}
                    alt="อุปกรณ์การเรียนน่ารัก"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <h2 className="text-lg font-semibold text-[#334155] dark:text-slate-100">
                  {searchQuery ? 'ยังหาแอปนี้ไม่เจอเลย' : 'ยังไม่มีแอปในหน้าหลักนะ'}
                </h2>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                  {searchQuery
                    ? 'ลองพิมพ์คำอื่นดูนะ หรือกดล้างคำค้นหา'
                    : 'คุณครูสามารถเข้าสู่คลังรหัสครูเพื่อเพิ่มแอปให้นักเรียนได้'}
                </p>
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="mt-4 h-11 px-5 rounded-[14px] bg-gradient-to-r from-[#38BDF8] to-[#65C7F7] hover:from-[#0EA5E9] hover:to-[#38BDF8] text-white text-sm font-medium cursor-pointer shadow-sm"
                  >
                    แสดงแอปทั้งหมด
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-5 gap-3.5 sm:gap-5">
                {filteredHomeApps.map((app) => {
                  const urlCheck = validateTargetUrl(app.target_url);
                  const theme = getCategoryTheme(app.category);
                  if (!urlCheck.valid) {
                    return (
                      <div
                        key={app.id}
                        className="relative overflow-hidden bg-white/80 dark:bg-slate-900/80 border-2 border-slate-200 dark:border-slate-800 rounded-[20px] p-4 sm:p-5 min-h-[192px] sm:min-h-[216px] flex flex-col items-center justify-center text-center gap-3.5 opacity-60"
                      >
                        <AppLogo
                          name={app.name}
                          logoType={app.logo_type}
                          logoValue={app.logo_value}
                          targetUrl={app.target_url}
                          size="lg"
                        />
                        <span className="text-[15px] font-semibold text-[#334155] dark:text-slate-100 line-clamp-2">
                          {app.name}
                        </span>
                      </div>
                    );
                  }

                  return (
                    <a
                      key={app.id}
                      href={urlCheck.normalizedUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => handleLaunchPublicApp(app)}
                      className={`group relative overflow-hidden bg-white/95 dark:bg-[#1a243b]/95 border-2 ${theme.tileBorderClass} rounded-[20px] p-4 sm:p-5 min-h-[192px] sm:min-h-[216px] flex flex-col items-center justify-center text-center gap-3.5 shadow-pastel transition-all duration-200 hover:-translate-y-1.5 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#65C7F7] ${theme.tileHoverClass}`}
                    >
                      <span
                        aria-hidden="true"
                        className={`absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r ${theme.topBarClass} opacity-90 group-hover:opacity-100 transition-opacity`}
                      />
                      <div className={`rounded-[24px] sm:rounded-[28px] transition-all duration-200 group-hover:scale-105 ${theme.iconGlowClass}`}>
                        <AppLogo
                          name={app.name}
                          logoType={app.logo_type}
                          logoValue={app.logo_value}
                          targetUrl={app.target_url}
                          size="lg"
                        />
                      </div>
                      <span className="text-[15px] sm:text-base font-semibold text-[#334155] dark:text-slate-100 transition-colors line-clamp-2 leading-snug">
                        {app.name}
                      </span>
                    </a>
                  );
                })}
              </div>
            )
          ) : filteredVaultApps.length === 0 ? (
            <div className="bg-white/95 dark:bg-[#172033]/95 border-2 border-[#A7D8F5] dark:border-sky-800/60 rounded-[20px] p-8 sm:p-10 text-center max-w-md mx-auto mt-6 shadow-pastel">
              <div className="w-24 h-24 rounded-[18px] overflow-hidden border-4 border-[#B8E8CE]/70 bg-[#ECFBF3] mx-auto mb-4 shadow-xs">
                <img
                  src={schoolSuppliesImg}
                  alt="อุปกรณ์การเรียนน่ารัก"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <h2 className="text-lg font-semibold text-[#334155] dark:text-slate-100">
                {searchQuery
                  ? 'ยังหาแอปนี้ไม่เจอเลย'
                  : 'ยังไม่มีรายการแอปในหมวดนี้'}
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {searchQuery
                  ? 'ลองเปลี่ยนคำค้นหา หรือเลือกดูจากทุกหมวดหมู่นะ'
                  : 'เพิ่มแอปการเรียนรู้ที่ใช้บ่อย พร้อมตั้งค่าโลโก้ ลิงก์ และรหัสผ่านที่เข้ารหัสปลอดภัย'}
              </p>
              <div className="mt-5 flex items-center justify-center gap-2">
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="h-11 px-5 rounded-[14px] border-2 border-[#A7D8F5] text-sm font-medium text-sky-800 dark:text-sky-200 hover:bg-[#EBF7FE] dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    ล้างคำค้นหา
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingApp(null);
                      setFormModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 h-11 px-5 rounded-[14px] bg-gradient-to-r from-[#38BDF8] to-[#65C7F7] hover:from-[#0EA5E9] hover:to-[#38BDF8] text-white text-sm font-medium shadow-sm cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    <span>เพิ่มแอปแรกของเรา</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              {settings.viewMode === 'table' && (
                <div className="hidden md:block bg-white/95 dark:bg-[#172033]/95 border-2 border-[#A7D8F5]/70 dark:border-slate-800 rounded-[20px] overflow-hidden shadow-pastel">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b-2 border-[#A7D8F5]/50 dark:border-slate-800 text-xs font-semibold text-[#334155] dark:text-slate-200 bg-gradient-to-r from-[#EBF7FE] via-[#FFFCF4] to-[#FFF0F5] dark:from-slate-900 dark:via-[#172033] dark:to-sky-950/30">
                          <th className="py-3 px-4">แอปพลิเคชัน</th>
                          <th className="py-3 px-4">หมวดหมู่</th>
                          <th className="py-3 px-4">ชื่อผู้ใช้ / อีเมล</th>
                          <th className="py-3 px-4 text-right">การจัดการ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800 text-sm">
                        {filteredVaultApps.map((app) => {
                          const urlCheck = validateTargetUrl(app.target_url);
                          const theme = getCategoryTheme(app.category);
                          return (
                            <tr
                              key={app.id}
                              className="hover:bg-blue-50/35 dark:hover:bg-slate-800/40 transition-colors"
                            >
                              <td className="py-2.5 px-4">
                                <div className="flex items-center gap-3 min-w-0">
                                  <AppLogo
                                    name={app.name}
                                    logoType={app.logo_type}
                                    logoValue={app.logo_value}
                                    targetUrl={app.target_url}
                                    size="sm"
                                  />
                                  <div className="min-w-0">
                                    <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                      {app.name}
                                    </div>
                                    <div className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate max-w-[220px]">
                                      {urlCheck.displayHost || app.target_url}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className={`py-2.5 px-4 text-xs font-medium whitespace-nowrap ${theme.textAccentClass}`}>
                                {app.category}
                              </td>
                              <td className="py-2.5 px-4 text-xs text-slate-700 dark:text-slate-300 max-w-[220px] truncate">
                                {app.credentials.username || '—'}
                              </td>
                              <td className="py-2.5 px-4">
                                <div className="flex items-center justify-end gap-1.5">
                                  {app.credentials.username && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleCopyText(
                                          app.credentials.username,
                                          `คัดลอกอีเมล / ชื่อผู้ใช้ของ ${app.name} สำเร็จแล้ว!`,
                                          false
                                        )
                                      }
                                      className="px-3 py-1.5 rounded-[12px] border border-[#A7D8F5] dark:border-sky-800/70 bg-[#EBF7FE] dark:bg-sky-950/30 text-xs font-medium text-sky-800 dark:text-sky-300 hover:bg-[#D8F0FD] dark:hover:bg-sky-950/60 cursor-pointer whitespace-nowrap transition-colors"
                                    >
                                      คัดลอกผู้ใช้
                                    </button>
                                  )}
                                  {app.credentials.password && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleCopyText(
                                          app.credentials.password,
                                          `คัดลอกรหัสผ่านของ ${app.name} สำเร็จแล้ว!`,
                                          true
                                        )
                                      }
                                      className="px-3 py-1.5 rounded-[12px] border border-[#B8E8CE] dark:border-emerald-800/70 bg-[#ECFBF3] dark:bg-emerald-950/30 text-xs font-medium text-emerald-800 dark:text-emerald-300 hover:bg-[#D8F5E5] dark:hover:bg-emerald-950/60 cursor-pointer whitespace-nowrap transition-colors"
                                    >
                                      คัดลอกรหัส
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setDetailApp(app)}
                                    className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200 dark:hover:bg-indigo-950/40 dark:hover:text-indigo-300 cursor-pointer whitespace-nowrap transition-colors"
                                  >
                                    รายละเอียด
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingApp(app);
                                      setFormModalOpen(true);
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-amber-200 dark:border-amber-800/70 bg-amber-50/60 dark:bg-amber-950/30 text-xs font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/60 cursor-pointer whitespace-nowrap transition-colors"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                    <span>แก้ไข</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPendingDeleteApp(app)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-rose-200 dark:border-rose-900/60 bg-rose-50/60 dark:bg-rose-950/30 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950/60 cursor-pointer whitespace-nowrap transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>ลบ</span>
                                  </button>
                                  {urlCheck.valid && (
                                    <a
                                      href={urlCheck.normalizedUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={() => handleLaunchPublicApp(app)}
                                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-xs font-semibold whitespace-nowrap shadow-2xs transition-all"
                                    >
                                      <span>เปิด</span>
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className={settings.viewMode === 'table' ? 'md:hidden space-y-3' : 'space-y-3'}>
                {navFilter.type !== 'recent' && !searchQuery && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    ลากวางหรือกดปุ่มลูกศรเพื่อจัดเรียงลำดับแอปตามต้องการ (บันทึกลำดับลงใน Vault อัตโนมัติ)
                  </p>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 sm:gap-4">
                  {filteredVaultApps.map((app, index) => {
                    const urlCheck = validateTargetUrl(app.target_url);
                    const theme = getCategoryTheme(app.category);
                    const isDragOver = dragOverId === app.id && draggedId !== app.id;
                    const canReorder = navFilter.type !== 'recent' && !searchQuery;

                    return (
                      <article
                        key={app.id}
                        draggable={canReorder}
                        onDragStart={() => setDraggedId(app.id)}
                        onDragOver={(e) => {
                          e.preventDefault();
                          if (dragOverId !== app.id) setDragOverId(app.id);
                        }}
                        onDragLeave={() => {
                          if (dragOverId === app.id) setDragOverId(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          handleDropReorder(app.id);
                        }}
                        onDragEnd={() => {
                          setDraggedId(null);
                          setDragOverId(null);
                        }}
                        className={`group relative overflow-hidden bg-white/95 dark:bg-[#1a243b]/95 border-2 rounded-[20px] p-4 sm:p-5 flex flex-col justify-between shadow-pastel transition-all hover:-translate-y-0.5 hover:shadow-pastel-hover ${
                          isDragOver
                            ? 'border-[#65C7F7] ring-4 ring-[#A7D8F5]/50'
                            : theme.tileBorderClass
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r ${theme.topBarClass} opacity-95`}
                        />

                        <div>
                          {/* Card Top Row */}
                          <div className="flex items-start justify-between gap-2.5 pt-0.5">
                            <div className="flex items-center gap-3 min-w-0">
                              <AppLogo
                                name={app.name}
                                logoType={app.logo_type}
                                logoValue={app.logo_value}
                                targetUrl={app.target_url}
                                size="md"
                              />
                              <div className="min-w-0">
                                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                                  {app.name}
                                </h3>
                                <div className="flex items-center gap-1.5 text-xs truncate">
                                  <span className={`shrink-0 font-medium ${theme.textAccentClass}`}>
                                    {app.category}
                                  </span>
                                  <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                                    ·
                                  </span>
                                  <span className="font-mono text-slate-500 dark:text-slate-400 truncate">
                                    {urlCheck.displayHost || app.target_url}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-0.5 shrink-0">
                              {canReorder && (
                                <div className="flex items-center md:hidden">
                                  <button
                                    type="button"
                                    disabled={index === 0}
                                    onClick={() => handleMoveApp(app.id, 'up')}
                                    aria-label={`เลื่อน ${app.name} ขึ้น`}
                                    className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                                  >
                                    <ChevronUp className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={index === filteredVaultApps.length - 1}
                                    onClick={() => handleMoveApp(app.id, 'down')}
                                    aria-label={`เลื่อน ${app.name} ลง`}
                                    className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                                  >
                                    <ChevronDown className="w-4 h-4" />
                                  </button>
                                </div>
                              )}
                              <button
                                type="button"
                                onClick={() => handleToggleFavorite(app)}
                                aria-label={
                                  app.is_favorite
                                    ? 'นำออกจากรายการโปรด'
                                    : 'เพิ่มในรายการโปรด'
                                }
                                className={`w-10 h-10 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center cursor-pointer transition-colors ${
                                  app.is_favorite
                                    ? 'text-amber-500 bg-amber-50/80 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-950/60'
                                    : 'text-slate-400 hover:text-amber-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                                }`}
                              >
                                <Star
                                  className={`w-4 h-4 ${app.is_favorite ? 'fill-current' : ''}`}
                                />
                              </button>
                              {canReorder && (
                                <span
                                  title="ลากเพื่อจัดเรียง"
                                  className="hidden md:flex w-7 h-8 items-center justify-center text-slate-300 dark:text-slate-600 cursor-grab active:cursor-grabbing"
                                >
                                  <GripVertical className="w-4 h-4" />
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Credential Preview Line */}
                          <div className="mt-3.5 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 text-xs">
                            <span className="text-slate-600 dark:text-slate-400 truncate">
                              {app.credentials.username || 'ยังไม่ได้ระบุชื่อผู้ใช้'}
                            </span>
                            <span className="font-mono text-slate-400 dark:text-slate-500 shrink-0">
                              {app.credentials.password ? '••••••••' : 'ไม่มีรหัสผ่าน'}
                            </span>
                          </div>
                        </div>

                        {/* Card Actions */}
                        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={!app.credentials.username}
                              onClick={() =>
                                handleCopyText(
                                  app.credentials.username,
                                  `คัดลอกอีเมล / ชื่อผู้ใช้ของ ${app.name} สำเร็จแล้ว!`,
                                  false
                                )
                              }
                              title="คัดลอกชื่อผู้ใช้"
                              className="inline-flex items-center gap-1 h-10 sm:h-9 px-3 rounded-[12px] border border-[#A7D8F5] dark:border-sky-800/70 bg-[#EBF7FE] dark:bg-sky-950/30 text-xs font-medium text-sky-800 dark:text-sky-300 hover:bg-[#D8F0FD] dark:hover:bg-sky-950/60 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap transition-colors"
                            >
                              <User className="w-3.5 h-3.5" />
                              <span>ผู้ใช้</span>
                            </button>

                            <button
                              type="button"
                              disabled={!app.credentials.password}
                              onClick={() =>
                                handleCopyText(
                                  app.credentials.password,
                                  `คัดลอกรหัสผ่านของ ${app.name} สำเร็จแล้ว!`,
                                  true
                                )
                              }
                              title="คัดลอกรหัสผ่าน (ล้างอัตโนมัติ)"
                              className="inline-flex items-center gap-1 h-10 sm:h-9 px-3 rounded-[12px] border border-[#B8E8CE] dark:border-emerald-800/70 bg-[#ECFBF3] dark:bg-emerald-950/30 text-xs font-medium text-emerald-800 dark:text-emerald-300 hover:bg-[#D8F5E5] dark:hover:bg-emerald-950/60 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap transition-colors"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>รหัส</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setDetailApp(app)}
                              title="ดูรายละเอียด"
                              aria-label={`ดูรายละเอียด ${app.name}`}
                              className="w-10 h-10 sm:w-9 sm:h-9 rounded-[12px] border border-[#D8C9FF] dark:border-slate-700 bg-[#F3EEFF] dark:bg-slate-800/60 flex items-center justify-center text-violet-700 dark:text-violet-300 hover:bg-[#E7DCFF] cursor-pointer transition-colors"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setEditingApp(app);
                                setFormModalOpen(true);
                              }}
                              title="แก้ไขข้อมูลแอป"
                              aria-label={`แก้ไข ${app.name}`}
                              className="w-10 h-10 sm:w-9 sm:h-9 rounded-[12px] border border-[#FFE69A] dark:border-amber-800/70 bg-[#FFF9E6] dark:bg-amber-950/30 flex items-center justify-center text-amber-700 dark:text-amber-300 hover:bg-[#FFF0C2] cursor-pointer transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => setPendingDeleteApp(app)}
                              title="ลบแอป"
                              aria-label={`ลบ ${app.name}`}
                              className="w-10 h-10 sm:w-9 sm:h-9 rounded-[12px] border border-[#FFBFD3] dark:border-rose-900/60 bg-[#FFF0F5] dark:bg-rose-950/30 flex items-center justify-center text-rose-600 dark:text-rose-400 hover:bg-[#FFE0EA] cursor-pointer transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {urlCheck.valid ? (
                            <a
                              href={urlCheck.normalizedUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => handleLaunchPublicApp(app)}
                              className="inline-flex items-center gap-1.5 h-10 sm:h-9 px-3.5 rounded-[14px] bg-gradient-to-r from-[#38BDF8] to-[#65C7F7] hover:from-[#0EA5E9] hover:to-[#38BDF8] text-white text-xs font-medium whitespace-nowrap shrink-0 ml-auto shadow-sm transition-all hover:-translate-y-0.5"
                            >
                              <span>เปิดแอป</span>
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          ) : (
                            <span className="text-xs text-rose-600 dark:text-rose-400 ml-auto">
                              ลิงก์ไม่ถูกต้อง
                            </span>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </main>

      {/* Clipboard Auto-Clear Countdown Toast */}
      {clipboardNotice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 inset-x-3.5 sm:inset-x-auto sm:right-4 z-50 sm:max-w-sm mb-[env(safe-area-inset-bottom)] bg-[#334155]/95 dark:bg-[#1e293b]/95 backdrop-blur-md text-white border-2 border-[#A7D8F5]/70 rounded-[16px] px-4 py-3 shadow-xl flex items-center justify-between gap-4"
        >
          <div className="min-w-0">
            <p className="text-sm font-medium truncate">{clipboardNotice.label}</p>
            {clipboardNotice.isSensitive && (
              <p className="text-xs text-[#B8E8CE] mt-0.5 tabular-nums">
                ล้างข้อความอัตโนมัติใน {clipboardNotice.secondsLeft} วินาที
              </p>
            )}
          </div>
          {clipboardNotice.isSensitive && (
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(' ').catch(() => {});
                setClipboardNotice(null);
              }}
              className="px-3 py-1.5 rounded-[12px] bg-[#4EC995] hover:bg-[#3DB884] text-xs font-medium text-white cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              ล้างทันที
            </button>
          )}
        </div>
      )}

      {/* Protected Modals (rendered only when unlocked) */}
      {isUnlocked && (
        <>
          <AppFormModal
            isOpen={formModalOpen}
            editingApp={editingApp}
            categories={allCategories}
            onClose={() => {
              setFormModalOpen(false);
              setEditingApp(null);
            }}
            onSave={handleSaveApp}
          />

          <AppDetailModal
            app={detailApp}
            onClose={() => setDetailApp(null)}
            onEdit={(app) => {
              setEditingApp(app);
              setFormModalOpen(true);
            }}
            onDelete={handleDeleteApp}
            onCopyUsername={(u) =>
              handleCopyText(u, 'คัดลอกอีเมล / ชื่อผู้ใช้สำเร็จแล้ว!', false)
            }
            onCopyPassword={(p) =>
              handleCopyText(p, 'คัดลอกรหัสผ่านสำเร็จแล้ว!', true)
            }
            onLaunch={handleLaunchPublicApp}
          />

          <SecuritySettingsModal
            isOpen={settingsModalOpen}
            settings={settings}
            envelope={envelope}
            appCount={vaultApps.length}
            onClose={() => setSettingsModalOpen(false)}
            onUpdateSettings={handleUpdateSettings}
            onChangeMasterPassword={handleChangeMasterPassword}
            onExportBackup={() => {
              if (envelope) downloadEncryptedBackup(envelope, systemName);
            }}
          />

          {pendingDeleteApp && (
            <div
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-50 bg-slate-950/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
            >
              <div className="w-full max-w-sm bg-white dark:bg-[#172033] border-t-2 sm:border-2 border-[#FFBFD3] dark:border-rose-900/60 rounded-t-[20px] sm:rounded-[20px] p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-6 shadow-xl">
                <h2 className="text-base font-semibold text-[#334155] dark:text-slate-100">
                  ยืนยันลบ "{pendingDeleteApp.name}"?
                </h2>
                <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  รายการแอป โลโก้ ลิงก์ และรหัสผ่านที่บันทึกไว้สำหรับแอปนี้จะถูกลบออกจากคลังถาวร
                </p>
                <div className="mt-5 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingDeleteApp(null)}
                    className="h-11 sm:h-10 px-4 rounded-[14px] text-xs font-medium text-[#334155] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const idToDelete = pendingDeleteApp.id;
                      setPendingDeleteApp(null);
                      await handleDeleteApp(idToDelete);
                    }}
                    className="h-11 sm:h-10 px-4 rounded-[14px] text-xs font-medium bg-rose-500 hover:bg-rose-600 text-white cursor-pointer whitespace-nowrap"
                  >
                    ลบถาวร
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
