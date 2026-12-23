"use client";
import {
  AlarmClock, ArrowLeft, ArrowRight, BadgeCheck, Banknote, Bell, BellOff,
  BellRing, Briefcase, CalendarDays, Camera, ChartColumn, Check, CircleAlert,
  CircleCheck, CircleDot, CircleX, ClipboardList, Clock, Download, Eye,
  FileText, Flame, Folder, Gift, Globe, HandCoins, Heart, Home, Image as ImageIcon,
  Layers, LifeBuoy, Lightbulb, Lock, Mail, MapPin, Megaphone, Menu, MessageCircle,
  ChevronDown, EyeOff, ListFilter, Mic, Minus, Moon, Music, Package, PackageCheck, PartyPopper, Pencil, Percent, Phone,
  Play, Plus, Printer, Receipt, RotateCcw, Save, Search, Settings, Share2,
  ShieldCheck, ShoppingBag, ShoppingCart, Siren, Smartphone, Sparkles, Square,
  Star, StickyNote, Store, Sun, Tag, Target, Trash2, TriangleAlert, Trophy,
  Send, Truck, Undo2, Upload, User, Users, Volume2, VolumeX, Wallet, X, Zap,
  type LucideIcon,
} from "lucide-react";

/** Simple, consistent code-SVG icons for buttons, menus, nav and card actions.
 *  No emoji and no image files: every glyph is inline SVG (lucide paths),
 *  drawn in currentColor so it inherits the button/card colour. */
const ICONS = {
  alarm: AlarmClock, back: ArrowLeft, next: ArrowRight, verified: BadgeCheck,
  cash: Banknote, bell: Bell, bellOff: BellOff, bellRing: BellRing,
  briefcase: Briefcase, calendar: CalendarDays, camera: Camera, chart: ChartColumn,
  check: Check, alert: CircleAlert, checkCircle: CircleCheck, dot: CircleDot,
  xCircle: CircleX, clipboard: ClipboardList, clock: Clock, download: Download,
  eye: Eye, eyeOff: EyeOff, chevronDown: ChevronDown, filter: ListFilter, minus: Minus, send: Send, file: FileText, flame: Flame, folder: Folder, gift: Gift,
  globe: Globe, money: HandCoins, heart: Heart, home: Home, image: ImageIcon,
  layers: Layers, support: LifeBuoy, idea: Lightbulb, lock: Lock, mail: Mail,
  pin: MapPin, megaphone: Megaphone, menu: Menu, message: MessageCircle,
  mic: Mic, moon: Moon, music: Music, package: Package, packageCheck: PackageCheck,
  party: PartyPopper, edit: Pencil, percent: Percent, phone: Phone, play: Play,
  plus: Plus, print: Printer, receipt: Receipt, refund: RotateCcw, save: Save,
  search: Search, settings: Settings, share: Share2, shield: ShieldCheck,
  bag: ShoppingBag, cart: ShoppingCart, siren: Siren, phoneDevice: Smartphone,
  sparkles: Sparkles, stop: Square, star: Star, note: StickyNote, store: Store,
  sun: Sun, tag: Tag, target: Target, trash: Trash2, warning: TriangleAlert,
  trophy: Trophy, truck: Truck, undo: Undo2, upload: Upload, user: User,
  users: Users, volume: Volume2, mute: VolumeX, wallet: Wallet, x: X, zap: Zap,
} satisfies Record<string, LucideIcon>;

export type AppIconKind = keyof typeof ICONS;

export default function AppIcon({ kind, size = 18, className = "", strokeWidth = 2.2 }: {
  kind: AppIconKind; size?: number; className?: string; strokeWidth?: number;
}) {
  const Icon = ICONS[kind];
  return <Icon size={size} strokeWidth={strokeWidth} aria-hidden="true" className={`shrink-0 ${className}`} />;
}
