import React, { useEffect, useState } from "react";
import { View, Text, FlatList, TouchableOpacity, TextInput, StyleSheet, ScrollView, Alert } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { StatusBar } from "expo-status-bar";

// Same centralized backend as website + admin. Change for production.
const API = "https://firoza-super-shop-server.onrender.com"; // live production backend (same DB as website)
const taka = (n: number) => "৳" + Number(n || 0).toLocaleString("en-IN");

async function api(path: string, opts: any = {}) {
  const token = await AsyncStorage.getItem("firoza-token");
  const r = await fetch(API + path, {
    ...opts,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(opts.headers || {}) },
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.message || "Request failed");
  return d;
}

export default function App() {
  const [tab, setTab] = useState<"home" | "cart" | "orders" | "login">("home");
  const [products, setProducts] = useState<any[]>([]);
  const [cats, setCats] = useState<any[]>([]);
  const [cart, setCart] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [search, setSearch] = useState("");
  const [msg, setMsg] = useState("");

  const loadProducts = (q = "") =>
    api("/api/products?limit=30" + q).then(d => setProducts(d.data)).catch(e => setMsg("Backend unreachable: " + e.message));
  useEffect(() => {
    loadProducts();
    api("/api/categories").then(d => setCats(d.data)).catch(() => {});
    AsyncStorage.getItem("firoza-cart").then(v => v && setCart(JSON.parse(v)));
  }, []);

  const saveCart = (c: any[]) => { setCart(c); AsyncStorage.setItem("firoza-cart", JSON.stringify(c)); };
  const add = (p: any) => {
    const item = cart.find(i => i._id === p._id);
    saveCart(item ? cart.map(i => i._id === p._id ? { ...i, quantity: i.quantity + 1 } : i)
      : [...cart, { _id: p._id, name: p.name, price: p.effectivePrice ?? p.price, quantity: 1 }]);
    Alert.alert("Added to cart", p.name);
  };
  const subtotal = cart.reduce((s, i) => s + i.price * i.quantity, 0);

  async function login() {
    try {
      const d = await api("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
      await AsyncStorage.setItem("firoza-token", d.token);
      setMsg("Welcome, " + d.user.name); setTab("home");
    } catch (e: any) { setMsg(e.message); }
  }
  async function checkout() {
    try {
      for (const i of cart) await api("/api/cart", { method: "POST", body: JSON.stringify({ productId: i._id, quantity: i.quantity }) }).catch(() => {});
      const d = await api("/api/orders", { method: "POST", body: JSON.stringify({ address: { fullName: "Customer", phone: "01700000000", district: "Dhaka", details: "Dhaka" }, paymentMethod: "COD" }) });
      saveCart([]); Alert.alert("Order placed 🎉", d.data.orderNumber); setTab("orders"); loadOrders();
    } catch (e: any) { Alert.alert("Checkout", e.message + " (login first)"); setTab("login"); }
  }
  const loadOrders = () => api("/api/orders").then(d => setOrders(d.data)).catch(e => setMsg(e.message));

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <Text style={styles.logo}>FIROZA</Text>
        <Text style={styles.sub}>SUPER SHOP</Text>
      </View>
      {!!msg && <Text style={styles.msg}>{msg}</Text>}

      {tab === "home" && (
        <View style={{ flex: 1 }}>
          <TextInput style={styles.search} placeholder="Search chocolates, cosmetics…" value={search}
            onChangeText={t => { setSearch(t); loadProducts("&search=" + encodeURIComponent(t)); }} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 44 }}>
            <TouchableOpacity style={styles.chip} onPress={() => loadProducts()}><Text style={styles.chipText}>All</Text></TouchableOpacity>
            {cats.slice(0, 12).map(c => (
              <TouchableOpacity key={c._id} style={styles.chip} onPress={() => loadProducts("&category=" + c.slug)}>
                <Text style={styles.chipText}>{c.icon} {c.name}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
          <FlatList data={products} keyExtractor={p => p._id} numColumns={2} contentContainerStyle={{ padding: 8 }}
            renderItem={({ item: p }) => (
              <View style={styles.card}>
                <Text style={{ fontSize: 40, textAlign: "center" }}>🛍️</Text>
                <Text style={styles.brand}>{p.brand?.name || "Firoza"}</Text>
                <Text style={styles.name} numberOfLines={2}>{p.name}</Text>
                <Text style={styles.price}>{taka(p.effectivePrice ?? p.price)} {p.discountPercent > 0 && <Text style={{ color: "#ec4899" }}>-{p.discountPercent}%</Text>}</Text>
                <Text style={{ fontSize: 11, color: p.availableStock ? "#16a34a" : "#dc2626" }}>{p.availableStock ? `In stock (${p.availableStock})` : "Out of Stock"}</Text>
                <TouchableOpacity style={styles.btn} disabled={!p.availableStock} onPress={() => add(p)}>
                  <Text style={styles.btnText}>Add to Cart</Text>
                </TouchableOpacity>
              </View>
            )} />
        </View>
      )}

      {tab === "cart" && (
        <ScrollView style={{ padding: 16 }}>
          <Text style={styles.h}>Cart 🛒</Text>
          {cart.length === 0 && <Text style={{ color: "#64748b" }}>Cart is empty.</Text>}
          {cart.map(i => (
            <View key={i._id} style={styles.row}>
              <Text style={{ flex: 1 }}>{i.name} ×{i.quantity}</Text>
              <Text style={{ fontWeight: "700" }}>{taka(i.price * i.quantity)}</Text>
            </View>
          ))}
          {cart.length > 0 && <>
            <Text style={[styles.h, { marginTop: 16 }]}>Total: {taka(subtotal + (subtotal >= 1500 ? 0 : 60))}</Text>
            <TouchableOpacity style={styles.btn} onPress={checkout}><Text style={styles.btnText}>Place Order (Cash on Delivery)</Text></TouchableOpacity>
          </>}
        </ScrollView>
      )}

      {tab === "orders" && (
        <ScrollView style={{ padding: 16 }}>
          <Text style={styles.h}>My Orders 📦</Text>
          <TouchableOpacity style={styles.btn} onPress={loadOrders}><Text style={styles.btnText}>Refresh Orders</Text></TouchableOpacity>
          {orders.map(o => (
            <View key={o._id} style={[styles.row, { flexDirection: "column", alignItems: "flex-start" }]}>
              <Text style={{ fontWeight: "800" }}>{o.orderNumber} • {o.status}</Text>
              <Text style={{ color: "#64748b" }}>{o.items.map((x: any) => `${x.name} ×${x.quantity}`).join(", ")}</Text>
              <Text style={styles.price}>{taka(o.total)} • {o.paymentMethod}</Text>
            </View>
          ))}
        </ScrollView>
      )}

      {tab === "login" && (
        <View style={{ padding: 16 }}>
          <Text style={styles.h}>Login 👋</Text>
          <TextInput style={styles.search} value={email} onChangeText={setEmail} autoCapitalize="none" placeholder="Email" />
          <TextInput style={styles.search} value={password} onChangeText={setPassword} secureTextEntry placeholder="Password" />
          <TouchableOpacity style={styles.btn} onPress={login}><Text style={styles.btnText}>Login</Text></TouchableOpacity>
          <Text style={{ color: "#64748b", marginTop: 10 }}>OTP registration & Google sign-in: same API as website (/api/auth/*).</Text>
        </View>
      )}

      <View style={styles.tabs}>
        {([["home", "🏠 Home"], ["cart", `🛒 Cart (${cart.reduce((s, i) => s + i.quantity, 0)})`], ["orders", "📦 Orders"], ["login", "👤 Login"]] as const).map(([t, label]) => (
          <TouchableOpacity key={t} style={{ flex: 1, paddingVertical: 12 }} onPress={() => { setTab(t); if (t === "orders") loadOrders(); }}>
            <Text style={{ textAlign: "center", fontWeight: tab === t ? "800" : "500", color: tab === t ? "#6d28d9" : "#64748b" }}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#fbfaff", paddingTop: 44 },
  header: { alignItems: "center", paddingVertical: 8 },
  logo: { fontSize: 30, fontWeight: "900", color: "#6d28d9" },
  sub: { fontSize: 10, letterSpacing: 4, fontWeight: "700", color: "#64748b" },
  msg: { textAlign: "center", color: "#6d28d9", paddingHorizontal: 12, fontSize: 13 },
  search: { backgroundColor: "#fff", borderWidth: 1.5, borderColor: "#ddd6fe", borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10, margin: 10 },
  chip: { backgroundColor: "#f5f3ff", borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, marginLeft: 8, height: 36 },
  chipText: { fontWeight: "600", color: "#5b21b6", fontSize: 13 },
  card: { flex: 1, backgroundColor: "#fff", borderRadius: 18, padding: 12, margin: 6, shadowColor: "#000", shadowOpacity: 0.06, shadowRadius: 8, elevation: 2 },
  brand: { fontSize: 10, fontWeight: "800", color: "#7c3aed", textTransform: "uppercase" },
  name: { fontWeight: "700", minHeight: 36 },
  price: { fontWeight: "900", color: "#6d28d9", fontSize: 16, marginVertical: 2 },
  btn: { backgroundColor: "#7c3aed", borderRadius: 999, paddingVertical: 11, marginTop: 10, alignItems: "center" },
  btnText: { color: "#fff", fontWeight: "800" },
  h: { fontSize: 24, fontWeight: "900", marginBottom: 12 },
  row: { backgroundColor: "#fff", borderRadius: 16, padding: 14, marginBottom: 8, flexDirection: "row", alignItems: "center" },
  tabs: { flexDirection: "row", backgroundColor: "#fff", borderTopWidth: 1, borderTopColor: "#ede9fe" },
});
