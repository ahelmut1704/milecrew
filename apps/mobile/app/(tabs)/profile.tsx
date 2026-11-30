import { useEffect, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { brand } from '@milecrew/core';
import { api, API_URL } from '@/lib/api';
import { useSession, deviceDefaults } from '@/lib/session';
import { Body, Button, Card, Display, Eyebrow, useTheme, s } from '@/components/ui';

function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  const th = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: 'row', borderWidth: 2, borderColor: th.ink, borderRadius: 12, overflow: 'hidden' }}>
      {options.map(([v, l]) => (
        <Pressable key={v} accessibilityRole="radio" accessibilityState={{ checked: v === value }} onPress={() => onChange(v)} style={{ flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: v === value ? th.inverseBg : 'transparent' }}>
          <Text style={{ color: v === value ? th.inverseInk : th.ink, fontWeight: '800' }}>{l}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export default function Profile() {
  const { t, profile, signedIn, updateProfile, signOut } = useSession();
  const router = useRouter();
  const th = useTheme();
  const [country, setCountry] = useState(profile.residenceCountry ?? '');
  const [name, setName] = useState(profile.displayName);
  const [confirm, setConfirm] = useState('');
  // Keep editable fields in sync once the profile arrives from the server
  useEffect(() => { setName(profile.displayName); setCountry(profile.residenceCountry ?? ''); }, [profile.displayName, profile.residenceCountry]);
  if (!signedIn) return <SafeAreaView style={{ flex: 1, backgroundColor: th.bg }}><View style={s.screen}><Display size={44}>{t('tab.profile')}</Display><Button label={t('auth.emailTitle')} onPress={() => router.push('/signin')} /></View></SafeAreaView>;
  const input = { borderWidth: 2, borderColor: th.ink, borderRadius: 10, minHeight: 48, paddingHorizontal: 12, color: th.ink, fontSize: 17 } as const;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: th.bg }}>
      <ScrollView contentContainerStyle={s.screen}>
        <Display size={44}>{t('tab.profile')}</Display>
        <Card>
          <Eyebrow>Name your crew sees</Eyebrow>
          <TextInput style={input} value={name} maxLength={40} onChangeText={setName} onEndEditing={() => name.trim() && updateProfile({ displayName: name.trim() })} accessibilityLabel="Display name" />
          <Eyebrow>{t('profile.units')}</Eyebrow>
          <Segmented label={t('profile.units')} value={profile.units} options={[['km', 'km'], ['mi', 'mi']]} onChange={(v) => updateProfile({ units: v })} />
          <Eyebrow>{t('profile.language')}</Eyebrow>
          <Segmented label={t('profile.language')} value={profile.locale.startsWith('de') ? 'de-DE' : profile.locale.startsWith('en') ? profile.locale : 'en-US'} options={[['en-US', 'English'], ['de-DE', 'Deutsch']]} onChange={(v) => updateProfile({ locale: v })} />
          <Eyebrow>{t('profile.timeZone')}</Eyebrow>
          <Body>{profile.timeZone}</Body>
          {profile.timeZone !== deviceDefaults().timeZone && <Button kind="ghost" label={`Use this device: ${deviceDefaults().timeZone}`} onPress={() => updateProfile({ timeZone: deviceDefaults().timeZone })} />}
          <Body muted>Changing your time zone changes how deadlines are shown — never the deadline itself.</Body>
          <Eyebrow>{t('profile.residence')}</Eyebrow>
          <TextInput style={input} value={country} maxLength={2} autoCapitalize="characters" placeholder="GB" placeholderTextColor={th.muted} onChangeText={(v) => setCountry(v.toUpperCase())} onEndEditing={() => updateProfile({ residenceCountry: /^[A-Z]{2}$/.test(country) ? country : null })} accessibilityLabel={t('profile.residence')} />
          <Body muted>Used only to check which rewards or paid modes are offered where you live.</Body>
        </Card>
        <Card>
          <Eyebrow>{t('profile.privacy')}</Eyebrow>
          <Body>Your crew sees your name and progress %. Routes are never shown. Location is used only while you record.</Body>
          <Button kind="ghost" label={t('profile.export')} onPress={() => Linking.openURL(`${API_URL}/me`)} />
          <Button kind="ghost" label={t('profile.support')} onPress={() => Linking.openURL(`${brand.webUrl}/help`)} />
          <Button kind="ghost" label={t('profile.notifications')} onPress={() => Linking.openURL(`${API_URL}/me`)} />
        </Card>
        <Card>
          <Eyebrow>{t('profile.delete')}</Eyebrow>
          <Body muted>{t('profile.deleteConfirm')}</Body>
          <TextInput style={input} value={confirm} onChangeText={setConfirm} placeholder="DELETE" placeholderTextColor={th.muted} autoCapitalize="characters" accessibilityLabel="Type DELETE to confirm" />
          <Button kind="danger" label={t('profile.delete')} disabled={confirm !== 'DELETE'} onPress={async () => { await api('/api/me/delete', { confirm }); await signOut(); Alert.alert('Deleted'); }} />
        </Card>
        <Button kind="ghost" label={t('profile.signOut')} onPress={signOut} />
      </ScrollView>
    </SafeAreaView>
  );
}
