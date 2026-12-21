import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Linking,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { WebView } from "react-native-webview";
import { StatusBar } from "expo-status-bar";
import * as ScreenCapture from "expo-screen-capture";

// Live operator panel (same backend/database as admin + customer sites).
const OPERATOR_URL = "https://firoza-super-shop-operator.onrender.com";
const ALLOWED_HOST = "firoza-super-shop-operator.onrender.com";

export default function App() {
  const webRef = useRef<WebView>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    // Runtime FLAG_SECURE (Android) + screenshot prevention. The native
    // config plugin (plugins/withFlagSecure.js) also sets FLAG_SECURE in
    // MainActivity.onCreate, so protection is on from the first frame.
    ScreenCapture.preventScreenCaptureAsync().catch(() => {});
    const sub = ScreenCapture.addScreenshotListener(() => {
      Alert.alert(
        "🔒 স্ক্রিনশট বন্ধ",
        "নিরাপত্তার জন্য অপারেটর অ্যাপে স্ক্রিনশট নেওয়া যাবে না।"
      );
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    const onBack = () => {
      if (canGoBack) {
        webRef.current?.goBack();
        return true;
      }
      return false;
    };
    const sub = BackHandler.addEventListener("hardwareBackPress", onBack);
    return () => sub.remove();
  }, [canGoBack]);

  return (
    <View style={styles.root}>
      <StatusBar style="light" backgroundColor="#5b21b6" />
      <WebView
        ref={webRef}
        source={{ uri: OPERATOR_URL }}
        style={styles.web}
        javaScriptEnabled
        domStorageEnabled
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        pullToRefreshEnabled
        allowsBackForwardNavigationGestures
        onLoadStart={() => {
          setLoading(true);
          setFailed(false);
        }}
        onLoadEnd={() => setLoading(false)}
        onError={() => {
          setLoading(false);
          setFailed(true);
        }}
        onNavigationStateChange={(s) => setCanGoBack(s.canGoBack)}
        onShouldStartLoadWithRequest={(req) => {
          try {
            const url = new URL(req.url);
            if (url.hostname === ALLOWED_HOST) return true;
            // Call / WhatsApp buttons leave the app intentionally.
            if (["tel:", "sms:", "mailto:"].includes(url.protocol) ||
                url.hostname === "wa.me" ||
                url.hostname.endsWith("whatsapp.com")) {
              Linking.openURL(req.url).catch(() => {});
              return false;
            }
            return false;
          } catch {
            return false;
          }
        }}
      />
      {loading && !failed && (
        <View style={styles.overlay} pointerEvents="none">
          <ActivityIndicator size="large" color="#7c3aed" />
          <Text style={styles.overlayText}>ফিরোজা অপারেটর লোড হচ্ছে…</Text>
        </View>
      )}
      {failed && (
        <View style={styles.overlay}>
          <Text style={styles.failTitle}>ইন্টারনেট সংযোগ পাওয়া যাচ্ছে না</Text>
          <Text style={styles.overlayText}>
            সংযোগ ঠিক করে আবার চেষ্টা করুন।
          </Text>
          <TouchableOpacity
            style={styles.retry}
            onPress={() => {
              setFailed(false);
              webRef.current?.reload();
            }}
          >
            <Text style={styles.retryText}>আবার চেষ্টা করুন</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#5b21b6", paddingTop: 36 },
  web: { flex: 1, backgroundColor: "#ffffff" },
  overlay: {
    position: "absolute",
    top: 36,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    padding: 24,
    backgroundColor: "rgba(255,255,255,0.92)",
  },
  overlayText: { color: "#475569", fontSize: 15, textAlign: "center" },
  failTitle: { color: "#1e293b", fontSize: 20, fontWeight: "800", textAlign: "center" },
  retry: {
    backgroundColor: "#7c3aed",
    borderRadius: 999,
    paddingHorizontal: 28,
    paddingVertical: 13,
  },
  retryText: { color: "#ffffff", fontWeight: "800", fontSize: 16 },
});
