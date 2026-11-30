import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/** Session token in the OS keychain/keystore; AsyncStorage fallback on web only. */
export const tokenStore = {
  get: () => (Platform.OS === 'web' ? AsyncStorage.getItem('mc_token') : SecureStore.getItemAsync('mc_token')),
  set: (t: string) => (Platform.OS === 'web' ? AsyncStorage.setItem('mc_token', t) : SecureStore.setItemAsync('mc_token', t)),
  clear: () => (Platform.OS === 'web' ? AsyncStorage.removeItem('mc_token') : SecureStore.deleteItemAsync('mc_token')),
};

export async function getJSON<T>(key: string, fallback: T): Promise<T> {
  try { const v = await AsyncStorage.getItem(key); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; }
}
export const setJSON = (key: string, v: unknown) => AsyncStorage.setItem(key, JSON.stringify(v));
export const remove = (key: string) => AsyncStorage.removeItem(key);
