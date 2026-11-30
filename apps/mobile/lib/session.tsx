import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getLocales, getCalendars } from 'expo-localization';
import NetInfo from '@react-native-community/netinfo';
import { AppState } from 'react-native';
import { createT, type DistanceUnit } from '@milecrew/core';
import { api } from './api';
import { tokenStore, getJSON, setJSON } from './storage';
import { flush } from './queue';

type Profile = { displayName: string; locale: string; units: DistanceUnit; timeZone: string; residenceCountry: string | null };
type Ctx = {
  ready: boolean; signedIn: boolean; online: boolean; profile: Profile; t: ReturnType<typeof createT>['t']; tp: ReturnType<typeof createT>['tp'];
  signIn: (token: string) => Promise<void>; signOut: () => Promise<void>; refreshProfile: () => Promise<void>; updateProfile: (p: Partial<Profile> & Record<string, unknown>) => Promise<void>;
  pendingInvite: { code?: string; ref?: string } | null; setPendingInvite: (p: { code?: string; ref?: string } | null) => void;
};
const C = createContext<Ctx>(null as any);

/** Device language, time zone and units are editable defaults — never used for eligibility. */
function deviceDefaults(): Profile {
  const loc = getLocales()[0];
  const tz = getCalendars()[0]?.timeZone ?? 'UTC';
  return { displayName: '', locale: loc?.languageTag ?? 'en-US', units: loc?.measurementSystem === 'metric' ? 'km' : 'mi', timeZone: tz, residenceCountry: null };
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [online, setOnline] = useState(true);
  const [profile, setProfile] = useState<Profile>(deviceDefaults());
  const [pendingInvite, setPI] = useState<{ code?: string; ref?: string } | null>(null);

  const refreshProfile = useCallback(async () => {
    try {
      const me = await api('/api/me');
      setProfile({ ...me.profile });
      await setJSON('mc_profile', me.profile);
    } catch (e: any) {
      if (e.status === 401) { await tokenStore.clear(); setSignedIn(false); }
    }
  }, []);

  useEffect(() => {
    (async () => {
      const cached = await getJSON<Profile | null>('mc_profile', null);
      if (cached) setProfile(cached);
      setPI(await getJSON('mc_pending_invite', null));
      const tok = await tokenStore.get();
      setSignedIn(!!tok);
      setReady(true);
      if (tok) { refreshProfile(); flush().catch(() => {}); }
    })();
    const unsub = NetInfo.addEventListener((s) => {
      const on = !!s.isConnected && s.isInternetReachable !== false;
      setOnline(on);
      if (on) flush().catch(() => {});
    });
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') flush().catch(() => {}); });
    return () => { unsub(); sub.remove(); };
  }, [refreshProfile]);

  const value = useMemo<Ctx>(() => {
    const { t, tp } = createT(profile.locale);
    return {
      ready, signedIn, online, profile, t, tp, pendingInvite,
      setPendingInvite: (p) => { setPI(p); setJSON('mc_pending_invite', p); },
      signIn: async (token) => { await tokenStore.set(token); setSignedIn(true); await refreshProfile(); },
      signOut: async () => { try { await api('/api/auth/signout', {}); } catch { /* offline: still clear locally */ } await tokenStore.clear(); setSignedIn(false); },
      refreshProfile,
      updateProfile: async (p) => { setProfile((x) => ({ ...x, ...(p as any) })); await api('/api/me', p, 'PATCH'); await refreshProfile(); },
    };
  }, [ready, signedIn, online, profile, pendingInvite, refreshProfile]);
  return <C.Provider value={value}>{children}</C.Provider>;
}
export const useSession = () => useContext(C);
export { deviceDefaults };
