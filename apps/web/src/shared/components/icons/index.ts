// Static icon barrel for apps/web — hand-maintained (NOT auto-generated).
// Re-exports the legacy react-icons identifiers (Fi*/Lu*) as plain, non-animated
// Lucide components, plus the channels' brand marks (`@pingo/theme/channels`). Add or rename
// an icon by editing this file directly.
//
// Every Lucide icon is passed through `lucide()` so it defaults to a **1em** box
// (matching Chakra's own `<Icon>` and the channel marks of `@pingo/theme/channels`)
// instead of Lucide's fixed 24px. This keeps the react-icons render contract the
// app was built on — a bare `<FiX />`, `icon={<FiX />}` or `separator={<FiX />}`
// scales with the surrounding font size — while explicit `size` / `boxSize` still
// win. Without this, every unsized usage would render at a broken 24px.
import { createElement, forwardRef } from "react";
import type { ComponentType, SVGProps } from "react";
import {
  Activity,
  CircleAlert,
  TriangleAlert,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  AtSign,
  Ban,
  Calendar,
  Camera,
  Check,
  CheckCheck,
  CircleCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  CirclePlay,
  Clock,
  CloudUpload,
  Code,
  Copy,
  CornerUpLeft,
  Download,
  Ellipsis,
  EllipsisVertical,
  ExternalLink,
  Eye,
  EyeOff,
  File,
  FileText,
  Film,
  Filter,
  FlaskConical,
  Grid,
  Headphones,
  Heart,
  Image,
  Inbox,
  KeyRound,
  Info,
  Link,
  List,
  LogOut,
  MapPin,
  MessageCircle,
  Mic,
  Monitor,
  Moon,
  PanelRight,
  Paperclip,
  Pause,
  Pencil,
  Play,
  Plus,
  Power,
  RefreshCw,
  Search,
  Send,
  Settings,
  Smartphone,
  Smile,
  Sticker,
  Sun,
  Tag,
  Terminal,
  Trash2,
  Type,
  User,
  Users,
  X,
} from "lucide-react";

/**
 * Structural component type mirroring how react-icons' `IconType` was used
 * across the app (`icon: IconType`). Both the Lucide re-exports below and the
 * channel marks of `@pingo/theme/channels` satisfy it.
 */
export type IconType = ComponentType<
  SVGProps<SVGSVGElement> & {
    size?: number | string;
    color?: string;
    strokeWidth?: number | string;
    title?: string;
  }
>;

type IconProps = SVGProps<SVGSVGElement> & {
  size?: number | string;
  color?: string;
  strokeWidth?: number | string;
  title?: string;
};

/**
 * Wrap a raw Lucide icon so it defaults to a 1em box. Lucide ships a fixed 24px
 * default; the app's layout (and the channel marks) assume the react-icons 1em
 * contract, so unsized usages would otherwise render oversized. `size="1em"` is
 * applied first, then `{...props}`, so any explicit `size` (and Chakra's
 * `boxSize`, which lands as a width/height className via `<Icon as>`/`<Box as>`)
 * still overrides it.
 */
function lucide(Base: IconType, displayName: string): IconType {
  const Wrapped = forwardRef<SVGSVGElement, IconProps>((props, ref) =>
    createElement(Base, { size: "1em", ...props, ref }),
  );
  Wrapped.displayName = displayName;
  return Wrapped as IconType;
}

export const FiActivity = lucide(Activity, "FiActivity");
export const FiAlertCircle = lucide(CircleAlert, "FiAlertCircle");
export const FiAlertTriangle = lucide(TriangleAlert, "FiAlertTriangle");
export const FiArrowDown = lucide(ArrowDown, "FiArrowDown");
export const FiArrowLeft = lucide(ArrowLeft, "FiArrowLeft");
export const FiArrowRight = lucide(ArrowRight, "FiArrowRight");
export const FiArrowUp = lucide(ArrowUp, "FiArrowUp");
export const FiAtSign = lucide(AtSign, "FiAtSign");
export const FiCalendar = lucide(Calendar, "FiCalendar");
export const FiCamera = lucide(Camera, "FiCamera");
export const FiCheck = lucide(Check, "FiCheck");
export const FiCheckCheck = lucide(CheckCheck, "FiCheckCheck");
export const FiCheckCircle = lucide(CircleCheck, "FiCheckCircle");
export const FiChevronDown = lucide(ChevronDown, "FiChevronDown");
export const FiChevronLeft = lucide(ChevronLeft, "FiChevronLeft");
export const FiChevronRight = lucide(ChevronRight, "FiChevronRight");
export const FiClock = lucide(Clock, "FiClock");
export const FiCode = lucide(Code, "FiCode");
export const FiCopy = lucide(Copy, "FiCopy");
export const FiCornerUpLeft = lucide(CornerUpLeft, "FiCornerUpLeft");
export const FiDownload = lucide(Download, "FiDownload");
export const FiEdit2 = lucide(Pencil, "FiEdit2");
export const FiExternalLink = lucide(ExternalLink, "FiExternalLink");
export const FiEye = lucide(Eye, "FiEye");
export const FiEyeOff = lucide(EyeOff, "FiEyeOff");
export const FiFile = lucide(File, "FiFile");
export const FiFileText = lucide(FileText, "FiFileText");
export const FiFilm = lucide(Film, "FiFilm");
export const FiFilter = lucide(Filter, "FiFilter");
export const FiFlask = lucide(FlaskConical, "FiFlask");
export const FiGrid = lucide(Grid, "FiGrid");
export const FiHeadphones = lucide(Headphones, "FiHeadphones");
export const FiHeart = lucide(Heart, "FiHeart");
export const FiHelpCircle = lucide(CircleHelp, "FiHelpCircle");
export const FiImage = lucide(Image, "FiImage");
export const FiInbox = lucide(Inbox, "FiInbox");
export const FiInfo = lucide(Info, "FiInfo");
export const FiKey = lucide(KeyRound, "FiKey");
export const FiSidebar = lucide(PanelRight, "FiSidebar");
export const FiLink = lucide(Link, "FiLink");
export const FiList = lucide(List, "FiList");
export const FiLogOut = lucide(LogOut, "FiLogOut");
export const FiMapPin = lucide(MapPin, "FiMapPin");
export const FiMessageCircle = lucide(MessageCircle, "FiMessageCircle");
export const FiMic = lucide(Mic, "FiMic");
export const FiMonitor = lucide(Monitor, "FiMonitor");
export const FiMoon = lucide(Moon, "FiMoon");
export const FiMoreHorizontal = lucide(Ellipsis, "FiMoreHorizontal");
export const FiMoreVertical = lucide(EllipsisVertical, "FiMoreVertical");
export const FiPaperclip = lucide(Paperclip, "FiPaperclip");
export const FiPause = lucide(Pause, "FiPause");
export const FiPlay = lucide(Play, "FiPlay");
export const FiPlayCircle = lucide(CirclePlay, "FiPlayCircle");
export const FiPlus = lucide(Plus, "FiPlus");
export const FiPower = lucide(Power, "FiPower");
export const FiRefreshCw = lucide(RefreshCw, "FiRefreshCw");
export const FiSearch = lucide(Search, "FiSearch");
export const FiSend = lucide(Send, "FiSend");
export const FiSettings = lucide(Settings, "FiSettings");
export const FiSmartphone = lucide(Smartphone, "FiSmartphone");
export const FiSlash = lucide(Ban, "FiSlash");
export const FiSmile = lucide(Smile, "FiSmile");
export const FiSun = lucide(Sun, "FiSun");
export const FiTag = lucide(Tag, "FiTag");
export const FiTerminal = lucide(Terminal, "FiTerminal");
export const FiTrash2 = lucide(Trash2, "FiTrash2");
export const FiType = lucide(Type, "FiType");
export const FiUploadCloud = lucide(CloudUpload, "FiUploadCloud");
export const FiUser = lucide(User, "FiUser");
export const FiUsers = lucide(Users, "FiUsers");
export const FiX = lucide(X, "FiX");
export const LuSticker = lucide(Sticker, "LuSticker");

// The channels' logos: fixed-color artwork, kept in the theme package
// with the mascot (`@pingo/theme/channels`).
export {
  FACEBOOK_BLUE,
  FACEBOOK_BLUE_ACTIVE,
  FacebookMark,
  InstagramTile,
  WhatsappOfficialTile,
  WhatsappTile,
} from "@pingo/theme/channels";
