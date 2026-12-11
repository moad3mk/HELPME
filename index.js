const {
  Client, GatewayIntentBits, Partials, REST, Routes,
  SlashCommandBuilder, EmbedBuilder, ActionRowBuilder,
  ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ChannelSelectMenuBuilder,
  AttachmentBuilder, AuditLogEvent, ChannelType,
  PermissionFlagsBits, ModalBuilder, TextInputBuilder,
  TextInputStyle
} = require("discord.js");

const { joinVoiceChannel, getVoiceConnection } = require("@discordjs/voice");
const PImage = require("pureimage");
const { PassThrough } = require("stream");
const fs = require("fs");

// =====================================
// الإعدادات
// =====================================

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;

if (!CLIENT_ID) {
  console.error("❌ CLIENT_ID غير موجود في إعدادات Environment Variables");
  process.exit(1);
}

const ADMIN_ROLE_ID = "1566628806079545386";

const MOD_ROLE_IDS = [
  "1566628806079545386",
  "1566629065190936626"
];

const LOG_CHANNEL_ID = "1569279353936814191";
const WELCOME_CHANNEL_ID = "1569283702675083325";

const TICKET_STAFF_ROLE_ID = "1569289358182187038";
const TICKET_CATEGORY_NAME = "Ticks";

// نظام AFK
const AFK_FILE = "./afk-data.json";
let afkUsers = {};



if (!TOKEN) {
  console.error("❌ DISCORD_TOKEN غير موجود في إعدادات HOKAS");
  process.exit(1);
}

// =====================================
// تشغيل البوت
// =====================================

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildMessageReactions
  ],
  partials: [
    Partials.Channel,
    Partials.Message,
    Partials.User,
    Partials.Reaction
  ]
});

const rouletteSessions = new Map();
const ticketClaimLocks = new Set();
const ticketCloseLocks = new Set();

let ticketCategoryId = null;

// نظام الفويسات المؤقتة (TempVoice)
const TEMPVOICE_FILE = "./tempvoice-data.json";
let tempVoiceData = {};
const tempVoiceCreating = new Set();
const tempVoiceDeleteTimers = new Map();

// اختصارات أوامر الشات المخصصة لكل سيرفر
const SHORTCUTS_FILE = "./shortcuts-data.json";
const SHORTCUT_TARGETS = ["باند", "فك_باند", "تايم", "فك_تايم", "مسح", "روليت", "الوان", "رول", "رولات", "قفل", "فتح", "اسم", "دخول", "خروج", "سجن", "فك_سجن", "اعدادات_سجن", "رصيدي", "تحويل", "إضافة_رصيد", "خصم"];
let commandShortcuts = {};

function loadCommandShortcuts() {
  try {
    if (fs.existsSync(SHORTCUTS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SHORTCUTS_FILE, "utf8"));
      commandShortcuts = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } else {
      commandShortcuts = {};
    }
  } catch (error) {
    console.error("خطأ في تحميل اختصارات الأوامر:", error);
    commandShortcuts = {};
  }
}

function saveCommandShortcuts() {
  try {
    const tempFile = `${SHORTCUTS_FILE}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(commandShortcuts, null, 2), "utf8");
    fs.renameSync(tempFile, SHORTCUTS_FILE);
  } catch (error) {
    console.error("خطأ في حفظ اختصارات الأوامر:", error);
  }
}

// =====================================
// أدوات مساعدة
// =====================================

function loadAfkData() {
  try {
    if (fs.existsSync(AFK_FILE)) {
      const data = JSON.parse(fs.readFileSync(AFK_FILE, "utf8"));
      afkUsers = data && typeof data === "object" && !Array.isArray(data) ? data : {};
    } else {
      afkUsers = {};
    }
  } catch (error) {
    console.error("خطأ في تحميل بيانات AFK:", error);
    afkUsers = {};
  }
}

function saveAfkData() {
  try {
    const tempFile = `${AFK_FILE}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(afkUsers, null, 2), "utf8");
    fs.renameSync(tempFile, AFK_FILE);
  } catch (error) {
    console.error("خطأ في حفظ بيانات AFK:", error);
  }
}

function formatAfkDuration(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const parts = [];
  if (days) parts.push(`${days} يوم`);
  if (hours) parts.push(`${hours} ساعة`);
  if (minutes) parts.push(`${minutes} دقيقة`);
  if (seconds && parts.length === 0) parts.push(`${seconds} ثانية`);
  return parts.length ? parts.join(" و") : "أقل من ثانية";
}

function hasAdmin(member) {
  return member.roles.cache.has(ADMIN_ROLE_ID);
}

function hasMod(member) {
  return MOD_ROLE_IDS.some(id => member.roles.cache.has(id));
}

function isTicketStaff(member, guildId = null) {
  if (hasAdmin(member)) return true;
  const cfg = guildId ? getGuildSettings(guildId).ticket : null;
  const configuredRoleId = cfg?.staffRoleId || null;
  if (configuredRoleId) return member?.roles?.cache?.has(configuredRoleId) || false;
  return member?.roles?.cache?.has(TICKET_STAFF_ROLE_ID) || false;
}

function canManageTicketSettings(member) {
  const roleIds = member?.roles?.cache ? [...member.roles.cache.keys()] : (Array.isArray(member?.roles) ? member.roles : []);
  return Boolean(member?.permissions?.has?.(PermissionFlagsBits.Administrator) || roleIds.includes(ADMIN_ROLE_ID) || member?.permissions?.has?.(PermissionFlagsBits.ManageGuild));
}

function getMentionedMember(message) {
  return message.mentions.members.first();
}

function getDuration(text) {
  if (!text) return null;

  const match = text.match(/^(\d+)(s|m|h|d)$/i);
  if (!match) return null;

  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();

  const multipliers = {
    s: 1000,
    m: 60000,
    h: 3600000,
    d: 86400000
  };

  const result = amount * multipliers[unit];

  if (result <= 0 || result > 28 * 86400000) return null;

  return result;
}

function parseDuration(text) {
  const ms = getDuration(text);
  if (!ms) return null;

  if (text.endsWith("s")) return `${text.slice(0, -1)} ثانية`;
  if (text.endsWith("m")) return `${text.slice(0, -1)} دقيقة`;
  if (text.endsWith("h")) return `${text.slice(0, -1)} ساعة`;
  if (text.endsWith("d")) return `${text.slice(0, -1)} يوم`;

  return text;
}

async function safeReply(interaction, content) {
  if (interaction.deferred || interaction.replied) {
    return interaction.followUp({
      content,
      ephemeral: true
    });
  }

  return interaction.reply({
    content,
    ephemeral: true
  });
}

function makeEmbed(title, description, color = 0x5865f2) {
  return new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .setDescription(description)
    .setTimestamp();
}

// =====================================
// إعدادات مستقلة لكل سيرفر: اللوقات والترحيب وصلاحيات الأوامر
// =====================================
const GUILD_SETTINGS_FILE = "./guild-settings.json";
let guildSettings = {};
function loadGuildSettings() {
  try {
    guildSettings = fs.existsSync(GUILD_SETTINGS_FILE)
      ? JSON.parse(fs.readFileSync(GUILD_SETTINGS_FILE, "utf8")) : {};
    if (!guildSettings || typeof guildSettings !== "object" || Array.isArray(guildSettings)) guildSettings = {};
  } catch (error) { console.error("تعذر تحميل إعدادات السيرفرات:", error); guildSettings = {}; }
}
function saveGuildSettings() {
  const tmp = `${GUILD_SETTINGS_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(guildSettings, null, 2), "utf8");
  fs.renameSync(tmp, GUILD_SETTINGS_FILE);
}
function getGuildSettings(guildId) {
  if (!guildSettings[guildId]) guildSettings[guildId] = { logs: { channelId: null, moderationChannelId: null, ticketChannelId: null, enabled: true }, globalCommandPermissions: { allowUsers: [], allowRoles: [], denyUsers: [], denyRoles: [] }, welcome: { channelId: null, message: "أهلاً {user} نورت سيرفر {server}!" }, commandPermissions: {} };
  const s = guildSettings[guildId];
  s.logs ||= { channelId: null, moderationChannelId: null, ticketChannelId: null, enabled: true };
  s.logs.moderationChannelId ??= s.logs.channelId || null;
  s.logs.ticketChannelId ??= null;
  s.logs.messagesChannelId ??= null;
  s.logs.categories ||= {};
  // نقل إعدادات اللوقات القديمة إلى الخيارين المستقلين 6 و7 دون فقدان الروم أو التفعيل.
  const oldProcedures = s.logs.categories.procedures;
  if (oldProcedures) {
    const oldEvents = Array.isArray(oldProcedures.enabledEvents) ? oldProcedures.enabledEvents : [];
    if (!s.logs.categories.jail) s.logs.categories.jail = { channelId: oldProcedures.channelId || null, enabledEvents: oldEvents.filter(x => x === "jail" || x === "unjail") };
    oldProcedures.enabledEvents = oldEvents.filter(x => x !== "jail" && x !== "unjail");
  }
  const oldOther = s.logs.categories.other;
  if (oldOther) {
    const oldEvents = Array.isArray(oldOther.enabledEvents) ? oldOther.enabledEvents : [];
    if (!s.logs.categories.tickets) s.logs.categories.tickets = { channelId: oldOther.channelId || null, enabledEvents: oldEvents.includes("ticket_logs") ? ["ticket_logs"] : [] };
    oldOther.enabledEvents = oldEvents.filter(x => x !== "ticket_logs");
  }
  s.globalCommandPermissions ||= { allowUsers: [], allowRoles: [], denyUsers: [], denyRoles: [] };
  s.welcome ||= { channelId: null, message: "أهلاً {user} نورت سيرفر {server}!" };
  s.ticket ||= {};
  s.wallet ||= { balances: {} };
  if (!s.wallet.balances || typeof s.wallet.balances !== "object" || Array.isArray(s.wallet.balances)) s.wallet.balances = {};
  s.rating ||= { channelId: null, shortcut: "+", reviews: [] };
  s.rating.channelId ??= null;
  s.rating.shortcut ??= "+";
  if (typeof s.rating.shortcut !== "string" || !s.rating.shortcut.trim()) s.rating.shortcut = "+";
  s.rating.shortcut = s.rating.shortcut.trim();
  if (!Array.isArray(s.rating.reviews)) s.rating.reviews = [];
  s.ticket.counter = Number(s.ticket.counter) || 0;
  s.ticket.panelChannelId ??= null;
  s.ticket.staffRoleId ??= null;
  s.ticket.panelDescription ||= "مرحباً بيك في مركز التذاكر!\n\nاختار نوع التذكرة من الأزرار الموجودة تحت:\n\n🛒 **شراء**\nلفتح تذكرة خاصة بطلبات الشراء والاستفسار عن المنتجات والخدمات.\n\n🛠️ **دعم فني**\nلفتح تذكرة خاصة بالمشاكل التقنية وطلب المساعدة.\n\n━━━━━━━━━━━━━━━━━━\n🔒 التذكرة تكون خاصة بيك وبفريق الدعم.\n📩 اكتب طلبك أو مشكلتك بالتفصيل بعد فتح التذكرة.\n⚠️ الرجاء عدم فتح أكثر من تذكرة لنفس الموضوع.";
  s.ticket.buyLabel ||= "شراء"; s.ticket.buyEmoji ||= "🛒";
  s.ticket.supportLabel ||= "دعم فني"; s.ticket.supportEmoji ||= "🛠️";
  s.ticket.claimLabel ||= "استلام تكت"; s.ticket.claimEmoji ||= "📥";
  s.ticket.closeLabel ||= "قفل"; s.ticket.closeEmoji ||= "🔒";
  if (["تصكير تكت", "تصكير", "إغلاق تكت"].includes(s.ticket.closeLabel)) s.ticket.closeLabel = "قفل";
  s.ticket.addLabel ||= "إضافة شخص"; s.ticket.addEmoji ||= "➕";
  s.ticket.callLabel ||= "استدعاء"; s.ticket.callEmoji ||= "🔔";
  s.ticket.buyMessage ||= "أهلاً بيك {user} في قسم الشراء!\n\nيرجى كتابة طلبك بالتفصيل:\n\n• شن المنتج أو الخدمة اللي تبي تشتريها؟\n• شن الكمية المطلوبة؟\n• هل عندك أي استفسار إضافي؟\n\nبيتم مساعدتك من فريق التكتات في أقرب وقت.\n\n⚠️ لا ترسل كلمات المرور أو أي معلومات سرية.";
  s.ticket.supportMessage ||= "أهلاً بيك {user} في قسم الدعم الفني!\n\nيرجى شرح المشكلة اللي تواجهك بالتفصيل:\n\n• شن المشكلة اللي صارت معاك؟\n• متى بدأت المشكلة؟\n• هل عندك صورة أو توضيح للمشكلة؟\n\nبيتم مراجعة مشكلتك ومساعدتك في أقرب وقت.\n\n⚠️ لا ترسل كلمات المرور أو أي معلومات سرية.";
  s.colors ||= { channelId: null, roleIds: [] };
  if (!Array.isArray(s.colors.roleIds)) s.colors.roleIds = [];
  s.autoRoles ||= { roleIds: [] };
  if (!Array.isArray(s.autoRoles.roleIds)) s.autoRoles.roleIds = [];
  s.autoReplies ||= [
    { trigger: ".", response: "أحلى من نقط" },
    { trigger: "سلام عليكم", response: "عليكم السلام" },
    { trigger: "باك", response: "ولكم باك" }
  ];
  if (!Array.isArray(s.autoReplies)) s.autoReplies = [];
  s.commandPermissions ||= {};
  s.jail ||= { roleId: null, visibleChannelIds: [], members: {} };
  s.jail.roleId ??= null;
  if (!Array.isArray(s.jail.visibleChannelIds)) s.jail.visibleChannelIds = [];
  if (!s.jail.members || typeof s.jail.members !== "object" || Array.isArray(s.jail.members)) s.jail.members = {};
  return s;
}
function canManageBotSettings(member) {
  return Boolean(member && (member.permissions?.has(PermissionFlagsBits.Administrator) || hasAdmin(member)));
}
function hasExplicitCommandAllow(guildId, commandName, member) {
  const cfg = getGuildSettings(guildId);
  const global = cfg.globalCommandPermissions || {};
  if ((global.allowUsers || []).includes(member.id) || (global.allowRoles || []).some(id => member.roles?.cache?.has(id))) return true;
  const rules = cfg.commandPermissions[commandName];
  if (!rules) return false;
  return (rules.allowUsers || []).includes(member.id) || (rules.allowRoles || []).some(id => member.roles?.cache?.has(id));
}
function checkConfiguredCommandPermission(guildId, commandName, member) {
  const cfg = getGuildSettings(guildId);
  const roles = member.roles?.cache;
  const global = cfg.globalCommandPermissions || {};
  // المنع الصريح يتقدم على السماح العام أو الخاص
  if ((global.denyUsers || []).includes(member.id) || (global.denyRoles || []).some(id => roles?.has(id))) return false;
  const rules = cfg.commandPermissions[commandName];
  if (rules && ((rules.denyUsers || []).includes(member.id) || (rules.denyRoles || []).some(id => roles?.has(id)))) return false;
  if (hasExplicitCommandAllow(guildId, commandName, member)) return true;
  if (rules && ((rules.allowUsers || []).length || (rules.allowRoles || []).length)) return false;
  // السماح العام يضيف صلاحية للأشخاص المحددين فقط ولا يقفل الأوامر عن بقية الأعضاء
  return true;
}
function canUseRating(member, guildId) {
  if (!member) return false;
  const cfg = getGuildSettings(guildId);
  const global = cfg.globalCommandPermissions || {};
  const rules = cfg.commandPermissions?.["تقييم"] || {};
  const roles = member.roles?.cache;
  if ((global.denyUsers || []).includes(member.id) || (global.denyRoles || []).some(id => roles?.has(id))) return false;
  if ((rules.denyUsers || []).includes(member.id) || (rules.denyRoles || []).some(id => roles?.has(id))) return false;
  return canManageBotSettings(member) || hasExplicitCommandAllow(guildId, "تقييم", member);
}

function canUseRestrictedCommand(member, guildId, commandName) {
  if (!member) return false;
  const cfg = getGuildSettings(guildId);
  const global = cfg.globalCommandPermissions || {};
  const rules = cfg.commandPermissions?.[commandName] || {};
  const roles = member.roles?.cache;
  if ((global.denyUsers || []).includes(member.id) || (global.denyRoles || []).some(id => roles?.has(id))) return false;
  if ((rules.denyUsers || []).includes(member.id) || (rules.denyRoles || []).some(id => roles?.has(id))) return false;
  return canManageBotSettings(member) || hasExplicitCommandAllow(guildId, commandName, member);
}

function getWalletBalance(guildId, userId) {
  const wallet = getGuildSettings(guildId).wallet;
  const value = Number(wallet.balances[userId]);
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

function setWalletBalance(guildId, userId, milliDinars) {
  const wallet = getGuildSettings(guildId).wallet;
  wallet.balances[userId] = Math.max(0, Math.round(milliDinars));
  saveGuildSettings();
}

function parseWalletAmount(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000000) return null;
  const milli = Math.round(amount * 1000);
  return milli > 0 ? milli : null;
}

function formatWalletAmount(milliDinars) {
  return `${(Math.max(0, Number(milliDinars) || 0) / 1000).toLocaleString("en-US", {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3
  })} LYD`;
}

async function findEmojiAcrossBotGuilds(query) {
  const raw = String(query || "").trim();
  const mention = raw.match(/^<a?:([A-Za-z0-9_]{2,32}):(\d{17,20})>$/);
  const idMatch = raw.match(/^\d{17,20}$/);
  const wantedId = mention?.[2] || (idMatch ? raw : null);
  const wantedName = mention?.[1] || raw.replace(/^:/, "").replace(/:$/, "");
  for (const sourceGuild of client.guilds.cache.values()) {
    const emojis = await sourceGuild.emojis.fetch().catch(() => sourceGuild.emojis.cache);
    const found = wantedId
      ? emojis.get(wantedId)
      : emojis.find(item => item.name?.toLowerCase() === wantedName.toLowerCase());
    if (found) return found;
  }
  return null;
}

async function addEmojiToGuild(guild, query) {
  const source = await findEmojiAcrossBotGuilds(query);
  if (!source) return { ok: false, label: String(query), error: "ما لقيتش الإيموجي بالاسم أو الآيدي في السيرفرات اللي البوت موجود فيها." };
  const targetEmojis = await guild.emojis.fetch().catch(() => guild.emojis.cache);
  if (targetEmojis.has(source.id)) return { ok: false, label: source.name, error: "الإيموجي موجود بالفعل في هذا السيرفر." };
  const cleanName = String(source.name || "emoji").replace(/[^A-Za-z0-9_]/g, "_").replace(/^_+|_+$/g, "").slice(0, 32) || `em_${source.id.slice(-8)}`;
  const name = cleanName.length >= 2 ? cleanName : `em_${cleanName}`;
  const extension = source.animated ? "gif" : "png";
  const attachment = `https://cdn.discordapp.com/emojis/${source.id}.${extension}`;
  try {
    const created = await guild.emojis.create({ attachment, name });
    return { ok: true, label: `${created} (${created.name})` };
  } catch (error) {
    console.error("تعذر إضافة إيموجي:", error);
    return { ok: false, label: source.name, error: error?.code === 30008
      ? "وصل السيرفر للحد الأقصى من الإيموجيات."
      : (error?.message || "فشل رفع الإيموجي. تأكد من صلاحيات البوت وحجم الصورة.") };
  }
}

// =====================================
// اللوق العام
// =====================================

const LOG_CATEGORIES = {
  procedures: { label: "إجراءات", emoji: "🛡️", events: [
    ["ban", "حظر عضو"], ["timeout", "تايم عضو"], ["role_create", "إنشاء رتبة"], ["role_permissions", "تحديث صلاحيات رتبة"], ["channel_update", "تعديل روم"]
  ]},
  rooms: { label: "الرومات", emoji: "📁", events: [
    ["channel_create", "إنشاء روم"], ["channel_delete", "حذف روم"], ["channel_role", "إضافة/تعديل/حذف صلاحيات رتبة في روم"]
  ]},
  members: { label: "دخول・خروج", emoji: "👥", events: [
    ["member_join", "دخول عضو"], ["member_leave", "خروج عضو"]
  ]},
  messages: { label: "الرسائل", emoji: "💬", events: [
    ["message_edit", "تعديل رسالة"], ["message_delete", "حذف رسالة"]
  ]},
  other: { label: "أخرى", emoji: "✨", events: [
    ["reaction_add", "إضافة إيموجي على رسالة"], ["member_roles", "إضافة/حذف رتب عضو"], ["emoji_create", "إضافة إيموجي للسيرفر"], ["emoji_delete", "حذف إيموجي من السيرفر"], ["rating", "تقييم إداري"]
  ]},
  tickets: { label: "لوقات التكتات", emoji: "🎫", events: [
    ["ticket_logs", "فتح/استلام/إضافة عضو/إغلاق تكت + سجل المحادثة"]
  ]},
  jail: { label: "لوقات السجن", emoji: "🔒", events: [
    ["jail", "سجن عضو"], ["unjail", "فك سجن عضو"]
  ]}
};

function isLogEnabled(guildId, category, event) {
  const cfg = getGuildSettings(guildId).logs.categories?.[category];
  return Boolean(cfg?.channelId && Array.isArray(cfg.enabledEvents) && cfg.enabledEvents.includes(event));
}
async function sendConfiguredLog(guildId, category, event, title, description, color = 0x5865f2) {
  try {
    if (!guildId || !isLogEnabled(guildId, category, event)) return;
    const cfg = getGuildSettings(guildId).logs.categories[category];
    const channel = await client.channels.fetch(cfg.channelId).catch(() => null);
    if (!channel?.isTextBased()) return;
    await channel.send({ embeds: [new EmbedBuilder().setColor(color).setTitle(title).setDescription(String(description).slice(0, 4000)).setTimestamp()] });
  } catch (error) { console.error(`خطأ في لوق ${category}/${event}:`, error); }
}

// التوافق مع الأنظمة القديمة: اللوقات العامة القديمة لا تُرسل إلا من خلال إعدادات اللوحة الجديدة.
async function sendLog(title, description, color = 0x5865f2, guildId = null) {
  // اللوقات العامة القديمة تم إيقافها؛ الأنواع المطلوبة تُرسل من أحداثها المخصصة فقط.
  return;
}
async function sendMessageLog(title, description, color = 0xe67e22, guildId = null) {
  if (!guildId) return;
  const event = String(title).includes("تعديل") ? "message_edit" : "message_delete";
  await sendConfiguredLog(guildId, "messages", event, title, description, color);
}

function buildLogsPanel(guild, categoryKey = "procedures") {
  const cfg = getGuildSettings(guild.id).logs.categories;
  const category = LOG_CATEGORIES[categoryKey] ? categoryKey : "procedures";
  const def = LOG_CATEGORIES[category];
  const current = cfg[category] || { channelId: null, enabledEvents: [] };
  const eventRows = def.events.map(([value, label]) => ({ label, value, default: (current.enabledEvents || []).includes(value) }));
  const categoryMenu = new StringSelectMenuBuilder().setCustomId("logs_category").setPlaceholder("اختار قسم اللوقات").addOptions(
    Object.entries(LOG_CATEGORIES).map(([value, item]) => ({ label: item.label, value, emoji: item.emoji, default: value === category }))
  );
  const eventsMenu = new StringSelectMenuBuilder().setCustomId(`logs_events:${category}`).setPlaceholder("فعّل اللوقات اللي تبيها (المحدد حالياً مفعّل)").setMinValues(0).setMaxValues(def.events.length).addOptions(eventRows);
  const channelMenu = new ChannelSelectMenuBuilder().setCustomId(`logs_channel:${category}`).setPlaceholder("اختار روم تسجيل هذا القسم").setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setMinValues(1).setMaxValues(1);
  const status = (current.enabledEvents || []).map(id => def.events.find(e => e[0] === id)?.[1]).filter(Boolean);
  const channelText = current.channelId ? `<#${current.channelId}>` : "غير محدد";
  const embed = new EmbedBuilder().setColor(0x5865f2).setTitle(`${def.emoji} إعداد لوقات ${def.label}`)
    .setDescription(`**روم اللوق:** ${channelText}
**اللوقات المفعّلة:** ${status.length ? status.map(x => `• ${x}`).join("\n") : "لا يوجد لوقات مفعّلة"}

اختار الروم، وبعدها فعّل الأحداث من القائمة الثانية. التغييرات تُحفظ تلقائياً.`)
    .setFooter({ text: "إعدادات اللوقات مستقلة لكل سيرفر" });
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(categoryMenu), new ActionRowBuilder().addComponents(channelMenu), new ActionRowBuilder().addComponents(eventsMenu)] };
}

// =====================================
// لوق التكتات
// =====================================

async function sendTicketLog(title, description, color = 0x5865f2, guildId = null) {
  try {
    if (!guildId || !isLogEnabled(guildId, "tickets", "ticket_logs")) return null;
    const configuredId = getGuildSettings(guildId).logs.categories.tickets.channelId;
    const logChannel = await client.channels.fetch(configuredId).catch(() => null);
    if (!logChannel?.isTextBased()) return null;
    return await logChannel.send({ embeds: [new EmbedBuilder().setColor(color).setTitle(title).setDescription(String(description).slice(0, 4000)).setTimestamp()] });
  } catch (error) { console.error("خطأ في لوق التكتات:", error); return null; }
}

// =====================================
// إنشاء سجل محادثة التكت HTML
// =====================================

function escapeHTML(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

async function createTicketTranscript(channel, info) {
  console.log(`📄 جاري تجهيز سجل التكت #${info.number}`);

  const allMessages = [];
  let lastMessageId = null;

  while (true) {
    const options = { limit: 100 };

    if (lastMessageId) {
      options.before = lastMessageId;
    }

    const batch = await channel.messages.fetch(options);

    if (batch.size === 0) break;

    allMessages.push(...batch.values());
    lastMessageId = batch.last().id;

    if (batch.size < 100) break;
  }

  allMessages.sort((a, b) => a.createdTimestamp - b.createdTimestamp);

  const messageHTML = allMessages.map(message => {
    const authorName = escapeHTML(
      message.member?.displayName ||
      message.author?.globalName ||
      message.author?.username ||
      "عضو غير معروف"
    );

    const authorTag = escapeHTML(
      message.author?.tag || message.author?.username || ""
    );

    const avatar = message.author?.displayAvatarURL({
      extension: "png",
      size: 64
    }) || "";

    const time = new Date(message.createdTimestamp).toLocaleString("ar");
    const content = escapeHTML(message.content || "").replace(/\n/g, "<br>");

    let attachmentsHTML = "";

    if (message.attachments.size > 0) {
      attachmentsHTML = [...message.attachments.values()].map(file => {
        const url = escapeHTML(file.url);
        const name = escapeHTML(file.name || "مرفق");

        const isImage = file.contentType?.startsWith("image/") ||
          /\.(png|jpe?g|gif|webp)$/i.test(file.name || "");

        if (isImage) {
          return `
            <div class="attachment">
              <a href="${url}" target="_blank">${name}</a>
              <br>
              <a href="${url}" target="_blank">
                <img src="${url}" alt="${name}" class="message-image">
              </a>
            </div>
          `;
        }

        return `
          <div class="attachment">
            📎 <a href="${url}" target="_blank">${name}</a>
          </div>
        `;
      }).join("");
    }

    let embedsHTML = "";

    if (message.embeds.length > 0) {
      embedsHTML = message.embeds.map(embed => {
        const title = escapeHTML(embed.title || "");
        const description = escapeHTML(embed.description || "").replace(/\n/g, "<br>");

        return `
          <div class="embed">
            ${title ? `<strong>${title}</strong>` : ""}
            ${description ? `<p>${description}</p>` : ""}
          </div>
        `;
      }).join("");
    }

    let stickersHTML = "";

    if (message.stickers?.size) {
      stickersHTML = [...message.stickers.values()]
        .map(sticker => `<div>🎟️ ملصق: ${escapeHTML(sticker.name)}</div>`)
        .join("");
    }

    return `
      <div class="message">
        <img class="avatar" src="${escapeHTML(avatar)}" alt="">
        <div class="message-body">
          <div class="message-header">
            <strong>${authorName}</strong>
            <span class="tag">${authorTag}</span>
            <span class="time">${escapeHTML(time)}</span>
          </div>
          <div class="content">${content || "<span class='muted'>رسالة بدون نص</span>"}</div>
          ${attachmentsHTML}
          ${embedsHTML}
          ${stickersHTML}
        </div>
      </div>
    `;
  }).join("\n");

  const ticketType = info.type === "buy" ? "شراء" : "دعم فني";

  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>سجل التذكرة رقم ${escapeHTML(info.number)}</title>
<style>
  body { margin: 0; padding: 25px; background: #232428; color: #f2f3f5; font-family: Arial, sans-serif; }
  .container { max-width: 950px; margin: auto; }
  .header { background: #313338; border-radius: 12px; padding: 22px; margin-bottom: 22px; border-right: 5px solid #5865f2; }
  h1 { margin-top: 0; color: #ffffff; }
  .details { color: #b5bac1; line-height: 2; }
  .message { display: flex; gap: 13px; padding: 15px; margin-bottom: 10px; background: #2b2d31; border-radius: 9px; }
  .avatar { width: 42px; height: 42px; border-radius: 50%; }
  .message-body { min-width: 0; flex: 1; }
  .message-header { margin-bottom: 8px; }
  .tag, .time { color: #949ba4; font-size: 12px; margin-right: 8px; }
  .content { line-height: 1.7; overflow-wrap: anywhere; }
  .muted { color: #949ba4; }
  .attachment { margin-top: 10px; overflow-wrap: anywhere; }
  a { color: #00a8fc; }
  .message-image { max-width: 100%; max-height: 400px; border-radius: 8px; margin-top: 8px; }
  .embed { margin-top: 10px; padding: 12px; background: #1e1f22; border-right: 4px solid #5865f2; border-radius: 5px; }
  .empty { padding: 25px; text-align: center; color: #b5bac1; }
</style>
</head>
<body>
<div class="container">
  <div class="header">
    <h1>📄 سجل التذكرة رقم #${escapeHTML(info.number)}</h1>
    <div class="details">
      <div>نوع التذكرة: ${escapeHTML(ticketType)}</div>
      <div>صاحب التذكرة: ${escapeHTML(info.ownerId)}</div>
      <div>عدد الرسائل: ${allMessages.length}</div>
      <div>تاريخ إنشاء السجل: ${escapeHTML(new Date().toLocaleString("ar"))}</div>
    </div>
  </div>
  ${messageHTML || '<div class="empty">لا توجد رسائل في هذه التذكرة.</div>'}
</div>
</body>
</html>`;

  return Buffer.from(html, "utf8");
}

// =====================================
// عداد تكتات مستقل لكل سيرفر
// =====================================
function getNextTicketNumber(guildId) {
  const cfg = getGuildSettings(guildId).ticket;
  cfg.counter = (Number(cfg.counter) || 0) + 1;
  saveGuildSettings();
  return String(cfg.counter).padStart(3, "0");
}

// =====================================
// إنشاء كتالوج Ticks
// =====================================

async function ensureTicketCategory(guild) {
  try {
    const ticketCfg = getGuildSettings(guild.id).ticket;
    let category = ticketCfg.categoryId
      ? await guild.channels.fetch(ticketCfg.categoryId).catch(() => null)
      : null;
    if (category && category.type !== ChannelType.GuildCategory) category = null;
    if (!category) category = guild.channels.cache.find(
      channel =>
        channel.type === ChannelType.GuildCategory &&
        channel.name.toLowerCase() === TICKET_CATEGORY_NAME.toLowerCase()
    );

    if (!category) {
      category = await guild.channels.create({
        name: TICKET_CATEGORY_NAME,
        type: ChannelType.GuildCategory
      });

      console.log("✅ تم إنشاء كتالوج Ticks.");
    }

    ticketCategoryId = category.id;
    ticketCfg.categoryId = category.id;
    saveGuildSettings();
    return category;
  } catch (error) {
    console.error("خطأ في إنشاء كتالوج التكتات:", error);
    return null;
  }
}

// =====================================
// نظام اللوقز العام
// =====================================

client.on("guildAuditLogEntryCreate", async (entry, guild) => {
  try {
    const executor = entry.executor ? `<@${entry.executor.id}>` : "غير معروف";
    const targetId = entry.target?.id;
    const target = targetId ? `<@${targetId}>` : (entry.target?.name || entry.target?.tag || "غير معروف");
    const reason = entry.reason || "بدون سبب";
    const changes = entry.changes || [];

    if (entry.action === AuditLogEvent.MemberBanAdd)
      return sendConfiguredLog(guild.id, "procedures", "ban", "🔨 حظر عضو", `**العضو:** ${target}
**بواسطة:** ${executor}
**السبب:** ${reason}`, 0xe74c3c);

    if (entry.action === AuditLogEvent.MemberUpdate) {
      const timeout = changes.find(c => c.key === "communication_disabled_until");
      if (timeout && timeout.new) await sendConfiguredLog(guild.id, "procedures", "timeout", "⏱️ تايم عضو", `**العضو:** ${target}
**بواسطة:** ${executor}
**ينتهي:** <t:${Math.floor(new Date(timeout.new).getTime()/1000)}:F>
**السبب:** ${reason}`, 0xe67e22);
    }
    if (entry.action === AuditLogEvent.RoleCreate)
      await sendConfiguredLog(guild.id, "procedures", "role_create", "🎭 إنشاء رتبة", `**الرتبة:** ${entry.target?.name || target}
**بواسطة:** ${executor}`, 0x9b59b6);
    if (entry.action === AuditLogEvent.RoleUpdate && changes.some(c => c.key === "permissions")) {
      const oldP = changes.find(c => c.key === "permissions")?.old;
      const newP = changes.find(c => c.key === "permissions")?.new;
      await sendConfiguredLog(guild.id, "procedures", "role_permissions", "🔐 تحديث صلاحيات رتبة", `**الرتبة:** ${entry.target?.name || target}
**بواسطة:** ${executor}
**الصلاحيات السابقة:** \`${oldP ?? "غير متاح"}\`
**الصلاحيات الجديدة:** \`${newP ?? "غير متاح"}\``, 0x9b59b6);
    }
    if (entry.action === AuditLogEvent.ChannelCreate)
      await sendConfiguredLog(guild.id, "rooms", "channel_create", "📁 إنشاء روم", `**الروم:** ${entry.target?.name || target}
**بواسطة:** ${executor}`, 0x3498db);
    if (entry.action === AuditLogEvent.ChannelDelete)
      await sendConfiguredLog(guild.id, "rooms", "channel_delete", "🗑️ حذف روم", `**الروم:** ${entry.target?.name || target}
**بواسطة:** ${executor}`, 0xe74c3c);
    if (entry.action === AuditLogEvent.ChannelUpdate) {
      const changed = changes.map(change => {
        const format = value => {
          if (value === null || value === undefined || value === "") return "فارغ";
          if (typeof value === "object") return JSON.stringify(value).slice(0, 300);
          return String(value).slice(0, 300);
        };
        const labels = { name: "اسم الروم", topic: "وصف الروم", nsfw: "محتوى حساس", rate_limit_per_user: "مدة التبطيء", bitrate: "جودة الصوت", user_limit: "حد الأعضاء", parent_id: "الكتالوج", position: "الترتيب" };
        return `• **${labels[change.key] || change.key}:** ${format(change.old)} ← ${format(change.new)}`;
      }).join("\n") || "تم تعديل إعدادات الروم (تفاصيل التغيير غير متاحة)";
      await sendConfiguredLog(guild.id, "procedures", "channel_update", "🛠️ تعديل روم", `**الروم:** ${entry.target?.id ? `<#${entry.target.id}>` : (entry.target?.name || target)}\n**بواسطة:** ${executor}\n**السبب:** ${reason}\n**التعديلات:**\n${changed}`, 0xf1c40f);
    }
    if ([AuditLogEvent.ChannelOverwriteCreate, AuditLogEvent.ChannelOverwriteUpdate, AuditLogEvent.ChannelOverwriteDelete].includes(entry.action)) {
      const roleId = entry.target?.id;
      const roleName = guild.roles.cache.get(roleId)?.name || entry.target?.name || roleId || "غير معروف";
      const room = entry.extra?.channel || entry.target;
      const action = entry.action === AuditLogEvent.ChannelOverwriteCreate ? "إضافة صلاحيات" : entry.action === AuditLogEvent.ChannelOverwriteDelete ? "إزالة صلاحيات" : "تحديث صلاحيات";
      const permissionChanges = changes.map(c => `• ${c.key}: ${c.old ?? "—"} ← ${c.new ?? "—"}`).join("\n") || "تفاصيل الصلاحيات غير متاحة";
      await sendConfiguredLog(guild.id, "rooms", "channel_role", "🔑 تغيير صلاحيات رتبة في روم", `**الروم:** ${room?.id ? `<#${room.id}>` : "غير معروف"}
**الرتبة/الهدف:** ${roleName}
**الإجراء:** ${action}
**بواسطة:** ${executor}
**التغييرات:**
${permissionChanges}`, 0x3498db);
    }
    if (entry.action === AuditLogEvent.MemberRoleUpdate) {
      const added = changes.find(c => c.key === "$add")?.new || [];
      const removed = changes.find(c => c.key === "$remove")?.new || [];
      if (added.length || removed.length) {
        const roleList = arr => arr.map(r => r.name || r.id).join("، ") || "لا يوجد";
        await sendConfiguredLog(guild.id, "other", "member_roles", "🎭 تحديث رتب عضو", `**العضو:** ${target}
**الرتب المضافة:** ${roleList(added)}
**الرتب المحذوفة:** ${roleList(removed)}
**الفاعل:** ${executor}`, 0x9b59b6);
      }
    }
    if (entry.action === AuditLogEvent.EmojiCreate)
      await sendConfiguredLog(guild.id, "other", "emoji_create", "😀 إضافة إيموجي للسيرفر", `**الإيموجي:** ${entry.target?.name || "غير معروف"}
**بواسطة:** ${executor}`, 0x2ecc71);
    if (entry.action === AuditLogEvent.EmojiDelete)
      await sendConfiguredLog(guild.id, "other", "emoji_delete", "🗑️ حذف إيموجي من السيرفر", `**الإيموجي:** ${entry.target?.name || "غير معروف"}
**بواسطة:** ${executor}`, 0xe74c3c);
  } catch (error) { console.error("خطأ في نظام اللوقات المحددة:", error); }
});

// =====================================
// نظام الترحيب
// =====================================

client.on("guildMemberAdd", async member => {
  try {
    // حماية البوتات: السماح فقط بالبوت الذي أضافه مالك السيرفر، وطرد إضافات بقية الأعضاء.
    if (member.user.bot) {
      const botMember = member.guild.members.me;
      if (!botMember?.permissions.has(PermissionFlagsBits.ViewAuditLog)) {
        await sendLog("⚠️ حماية البوتات غير مكتملة", `دخل البوت ${member.user.tag}، لكن NEXUS لا يملك View Audit Log ولا يستطيع معرفة من أضافه. لم يتم اتخاذ إجراء. فعّل View Audit Log و Kick Members للبوت.`, 0xe67e22, member.guild.id);
        return;
      }
      let botAddEntry = null;
      for (let attempt = 0; attempt < 5 && !botAddEntry; attempt++) {
        const logs = await member.guild.fetchAuditLogs({ type: AuditLogEvent.BotAdd, limit: 10 }).catch(() => null);
        botAddEntry = logs?.entries?.find(entry => entry.target?.id === member.id) || null;
        if (!botAddEntry && attempt < 4) await new Promise(resolve => setTimeout(resolve, 1000));
      }
      const inviterId = botAddEntry?.executor?.id;
      if (inviterId === member.guild.ownerId) {
        await sendLog("🛡️ حماية البوتات: إضافة مسموحة", `**البوت:** ${member.user.tag} (${member.id})\n**أضافه مالك السيرفر:** <@${inviterId}>`, 0x2ecc71, member.guild.id);
        return;
      }
      const why = inviterId ? `أضافه العضو <@${inviterId}> وليس مالك السيرفر.` : "تعذر التحقق من سجل الإضافة بعد عدة محاولات؛ تم اعتباره غير مصرح.";
      await sendLog("🛡️ حماية البوتات: محاولة إضافة غير مصرح بها", `**البوت:** ${member.user.tag} (${member.id})\n**السبب:** ${why}\n**الإجراء:** محاولة طرد تلقائي.`, 0xe74c3c, member.guild.id);
      if (!botMember.permissions.has(PermissionFlagsBits.KickMembers)) {
        await sendLog("❌ حماية البوتات: فشل الطرد", `NEXUS لا يملك Kick Members لطرد ${member.user.tag}. فعّل الصلاحية وارفع رتبة البوت فوق رتبة البوت المضاف.`, 0xe74c3c, member.guild.id);
        return;
      }
      await member.kick("NEXUS Anti-Bot: only the server owner may add bots").catch(async error => {
        console.error("فشل طرد بوت غير مصرح:", error);
        await sendLog("❌ حماية البوتات: فشل الطرد", `تعذر طرد ${member.user.tag}.\n**الخطأ:** ${error.message || "غير معروف"}`, 0xe74c3c, member.guild.id);
      });
      return;
    }

    await sendConfiguredLog(member.guild.id, "members", "member_join", "📥 دخول عضو", `**العضو:** ${member}\n**الاسم:** ${member.user.tag}\n**عدد الأعضاء:** ${member.guild.memberCount}`, 0x2ecc71);

    // إعطاء الرتب التلقائية المضبوطة لكل سيرفر على حدة
    const autoRoleIds = getGuildSettings(member.guild.id).autoRoles.roleIds;
    for (const roleId of autoRoleIds) {
      const role = member.guild.roles.cache.get(roleId);
      if (!role || role.managed || role.position >= member.guild.members.me.roles.highest.position) continue;
      await member.roles.add(role, "رتبة تلقائية عند دخول السيرفر").catch(roleError => {
        console.error(`❌ فشل إعطاء الرتبة التلقائية ${roleId}:`, roleError);
      });
    }

    const welcomeCfg = getGuildSettings(member.guild.id).welcome;
    const welcomeChannel = await member.guild.channels.fetch(welcomeCfg.channelId || WELCOME_CHANNEL_ID).catch(() => null);
    if (!welcomeChannel || !welcomeChannel.isTextBased()) return;

    const embed = new EmbedBuilder()
      .setColor(0x2ecc71)
      .setTitle("🎉 عضو جديد انضم للسيرفر!")
      .setDescription(String(welcomeCfg.message || "أهلاً {user} نورت سيرفر {server}!").replaceAll("{user}", `${member}`).replaceAll("{server}", member.guild.name).replaceAll("{count}", String(member.guild.memberCount)))
      .setThumbnail(member.user.displayAvatarURL({ extension: "png", size: 256 }))
      .addFields({ name: "👥 عدد الأعضاء", value: `**${member.guild.memberCount}**`, inline: true })
      .setFooter({ text: `Welcome to ${member.guild.name}` })
      .setTimestamp();

    const files = [];

    await welcomeChannel.send({
      content: `🎊 نرحبوا بالعضو الجديد ${member}!`,
      embeds: [embed],
      files,
      allowedMentions: { users: [member.id] }
    });
  } catch (error) {
    console.error("خطأ في نظام الترحيب:", error);
  }
});

client.on("guildMemberRemove", async member => {
  await sendConfiguredLog(member.guild.id, "members", "member_leave", "📤 خروج عضو", `**العضو:** ${member.user.tag}\n**الاسم:** ${member.user.username}\n**ID:** \`${member.id}\`\n**عدد الأعضاء:** ${member.guild.memberCount}`, 0xe67e22);
});

// =====================================
// نظام تقييم الإداريين
// =====================================
function buildRatingPanel(guild) {
  const embed = new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle("⭐ تقييم فريق الإدارة")
    .setDescription("اضغط على زر **تقييم إداري**، واكتب اسم الإداري وتقييمك من 1 إلى 5 نجوم. سيتم نشر تقييمك تلقائياً في روم التقييم المحدد.")
    .setFooter({ text: guild.name })
    .setTimestamp();
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("rating_submit").setLabel("تقييم إداري").setEmoji("⭐").setStyle(ButtonStyle.Primary)
  );
  return { embeds: [embed], components: [row] };
}
function buildRatingSettingsPanel(guild) {
  const cfg = getGuildSettings(guild.id).rating;
  const channelMenu = new ChannelSelectMenuBuilder()
    .setCustomId("rating_channel_select")
    .setPlaceholder("حدد روم نشر التقييمات")
    .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
    .setMinValues(1).setMaxValues(1);
  const shortcutButton = new ButtonBuilder().setCustomId("rating_shortcut_edit")
    .setLabel("تحديث اختصار التقييم").setEmoji("⌨️").setStyle(ButtonStyle.Primary);
  const publishButton = new ButtonBuilder().setCustomId("rating_publish")
    .setLabel("نشر رسالة التقييم الآن").setEmoji("⭐").setStyle(ButtonStyle.Success);
  const channelText = cfg.channelId ? `<#${cfg.channelId}>` : "غير محدد";
  const embed = new EmbedBuilder().setColor(0xf1c40f).setTitle("⚙️ إعدادات التقييم")
    .setDescription(`**روم نشر التقييمات:** ${channelText}\\n**اختصار نشر رسالة التقييم:** ${cfg.shortcut || "+"}\\n\\nحدد الروم، وعدّل الاختصار اللي تبيه. لما العضو يقيّم إداري، ينشر البوت تقييمه تلقائياً كرسالة مستقلة في الروم المحدد.`);
  return { embeds: [embed], components: [
    new ActionRowBuilder().addComponents(channelMenu),
    new ActionRowBuilder().addComponents(shortcutButton, publishButton)
  ] };
}
function buildRatingShortcutModal(guild) {
  const current = getGuildSettings(guild.id).rating.shortcut || "+";
  const modal = new ModalBuilder().setCustomId("rating_shortcut_modal").setTitle("اختصار نشر التقييم");
  const input = new TextInputBuilder().setCustomId("rating_shortcut_value")
    .setLabel("اكتب الاختصار (مثال +)").setPlaceholder("+")
    .setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(32)
    .setValue(current.slice(0, 32));
  modal.addComponents(new ActionRowBuilder().addComponents(input));
  return modal;
}
function buildRatingModal() {
  const modal = new ModalBuilder().setCustomId("rating_submit_modal").setTitle("تقييم إداري");
  const admin = new TextInputBuilder().setCustomId("rating_admin").setLabel("منشن الإداري أو آيدي حسابه").setPlaceholder("@الإداري أو 123456789012345678").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(30);
  const stars = new TextInputBuilder().setCustomId("rating_stars").setLabel("التقييم من 1 إلى 5").setPlaceholder("5").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(1);
  const comment = new TextInputBuilder().setCustomId("rating_comment").setLabel("تعليقك (اختياري)").setPlaceholder("اكتب ملاحظتك باحترام").setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(500);
  modal.addComponents(new ActionRowBuilder().addComponents(admin), new ActionRowBuilder().addComponents(stars), new ActionRowBuilder().addComponents(comment));
  return modal;
}
async function publishRatingPanel(guild, destinationChannel = null) {
  const channelId = destinationChannel?.id || getGuildSettings(guild.id).rating.channelId;
  if (!channelId) return { ok: false, message: "❌ حدد روم التقييم أولاً من /اعدادات تقييم." };
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased()) return { ok: false, message: "❌ روم التقييم المحدد غير موجود أو لا يقبل الرسائل." };
  await channel.send(buildRatingPanel(guild));
  return { ok: true, message: `✅ تم نشر لوحة التقييم في ${channel}.` };
}

// =====================================
// نظام التكتات
// =====================================

function ticketButtons(guildId) {
  const cfg = getGuildSettings(guildId).ticket;
  const make = (id, label, emoji, style) => {
    const button = new ButtonBuilder().setCustomId(id).setLabel(String(label).slice(0, 80)).setStyle(style);
    if (emoji) button.setEmoji(emoji);
    return button;
  };
  return new ActionRowBuilder().addComponents(
    make("ticket_claim", cfg.claimLabel, cfg.claimEmoji, ButtonStyle.Success),
    make("ticket_close", cfg.closeLabel, cfg.closeEmoji, ButtonStyle.Danger),
    make("ticket_add", cfg.addLabel, cfg.addEmoji, ButtonStyle.Primary),
    make("ticket_call", cfg.callLabel, cfg.callEmoji, ButtonStyle.Secondary)
  );
}

function ticketPanelButtons(guildId) {
  const cfg = getGuildSettings(guildId).ticket;
  const make = (id, label, emoji, style) => {
    const button = new ButtonBuilder().setCustomId(id).setLabel(String(label).slice(0, 80)).setStyle(style);
    if (emoji) button.setEmoji(emoji);
    return button;
  };
  return new ActionRowBuilder().addComponents(
    make("ticket_open_buy", cfg.buyLabel, cfg.buyEmoji, ButtonStyle.Success),
    make("ticket_open_support", cfg.supportLabel, cfg.supportEmoji, ButtonStyle.Primary)
  );
}

async function sendTicketPanel(targetGuild = null) {
  try {
    const guild = targetGuild || client.guilds.cache.find(g => getGuildSettings(g.id).ticket.panelChannelId);
    if (!guild) return false;
    const channelId = getGuildSettings(guild.id).ticket.panelChannelId;
    if (!channelId) return false;
    const channel = await guild.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.isTextBased()) {
      console.log("❌ روم لوحة التكتات غير موجود.");
      return false;
    }

    // قراءة سجل الرسائل اختيارية؛ عدم امتلاك ReadMessageHistory لا يمنع نشر اللوحة.
    const messages = await channel.messages.fetch({ limit: 50 }).catch(error => {
      console.warn(`تعذر قراءة رسائل روم لوحة التكتات ${channel.id}:`, error.message);
      return null;
    });
    const existingPanel = messages?.find(message =>
      message.author.id === client.user.id &&
      message.embeds.some(embed => embed.title === "🎫 مركز التذاكر")
    ) || null;

    const botMember = guild.members.me || await guild.members.fetch(client.user.id).catch(() => null);
    const permissions = botMember ? channel.permissionsFor(botMember) : null;
    if (!permissions?.has(PermissionFlagsBits.ViewChannel) ||
        !permissions?.has(PermissionFlagsBits.SendMessages) ||
        !permissions?.has(PermissionFlagsBits.EmbedLinks)) {
      console.error(`صلاحيات ناقصة لنشر لوحة التكتات في ${channel.id}`);
      return false;
    }

    const cfg = getGuildSettings(channel.guild.id).ticket;
    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle("🎫 مركز التذاكر")
      .setDescription(cfg.panelDescription)
      .setFooter({ text: "اضغط على الزر المناسب لفتح تذكرتك" });

    const files = [];
    const customImagePath = cfg.panelImagePath;
    if (customImagePath && customImagePath.startsWith(`./ticket-panel-${guild.id}.`) && fs.existsSync(customImagePath)) {
      const imageName = `ticket-panel-image${customImagePath.slice(customImagePath.lastIndexOf("."))}`;
      files.push(new AttachmentBuilder(customImagePath, { name: imageName }));
      embed.setImage(`attachment://${imageName}`);
    }

    if (existingPanel) {
      await existingPanel.edit({ embeds: [embed], components: [ticketPanelButtons(channel.guild.id)], files });
      console.log("✅ تم تحديث لوحة التكتات.");
    } else {
      await channel.send({ embeds: [embed], components: [ticketPanelButtons(channel.guild.id)], files });
      console.log("✅ تم إرسال لوحة التكتات.");
    }
    return true;
  } catch (error) {
    console.error("خطأ في لوحة التكتات:", error);
    return false;
  }
}

function getTicketInfo(channel) {
  if (!channel || !channel.topic) return null;
  const owner = channel.topic.match(/ticketOwner=(\d+)/);
  const type = channel.topic.match(/ticketType=(buy|support)/);
  const claimer = channel.topic.match(/ticketClaimer=(\d+|none)/);
  const number = channel.topic.match(/ticketNumber=(\d+)/);
  const closed = channel.topic.includes("ticketClosed=true");
  if (!owner || !type || !claimer || !number) return null;
  return { ownerId: owner[1], type: type[1], claimerId: claimer[1], number: number[1], closed };
}

function makeTicketTopic(info) {
  return `ticketOwner=${info.ownerId};ticketType=${info.type};ticketClaimer=${info.claimerId};ticketNumber=${info.number};ticketClosed=${info.closed}`;
}

async function openTicket(interaction, type) {
  const guild = interaction.guild;
  const user = interaction.user;
  await interaction.deferReply({ ephemeral: true });

  const existing = guild.channels.cache.find(channel => {
    if (channel.type !== ChannelType.GuildText) return false;
    const info = getTicketInfo(channel);
    return info && info.ownerId === user.id && !info.closed;
  });

  if (existing) return interaction.editReply(`⚠️ عندك تذكرة مفتوحة بالفعل: <#${existing.id}>`);

  const botMember = guild.members.me || await guild.members.fetch(client.user.id).catch(() => null);
  if (!botMember) return interaction.editReply("❌ ما قدرتش نتحقق من عضوية البوت في السيرفر.");
  const missing = [];
  if (!botMember.permissions.has(PermissionFlagsBits.ManageChannels)) missing.push("Manage Channels");
  if (!botMember.permissions.has(PermissionFlagsBits.ViewChannel)) missing.push("View Channel");
  if (missing.length) return interaction.editReply(`❌ صلاحيات البوت ناقصة: **${missing.join(" + ")}**. فعّلها من Server Settings → Roles أو أعد دعوة البوت بالصلاحيات المطلوبة.`);

  const category = await ensureTicketCategory(guild);
  if (!category) return interaction.editReply("❌ فشل إنشاء/استخدام كتالوج التكتات. تأكد أن رتبة البوت أعلى من القيود وأن عنده Manage Channels.");

  const number = getNextTicketNumber(guild.id);
  const ticketName = `ticket-${number}`;
  const isBuy = type === "buy";
  let ticketChannel;

  try {
    ticketChannel = await guild.channels.create({
      name: ticketName,
      type: ChannelType.GuildText,
      parent: category.id,
      topic: makeTicketTopic({ ownerId: user.id, type, claimerId: "none", number, closed: false }),
      permissionOverwrites: [
        { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
        { id: user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks] },
        ...(getGuildSettings(guild.id).ticket.staffRoleId && guild.roles.cache.has(getGuildSettings(guild.id).ticket.staffRoleId)
          ? [{ id: getGuildSettings(guild.id).ticket.staffRoleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] }]
          : (guild.roles.cache.has(TICKET_STAFF_ROLE_ID) ? [{ id: TICKET_STAFF_ROLE_ID, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] }] : [])),
        { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.AttachFiles] }
      ]
    });
  } catch (error) {
    console.error("خطأ في إنشاء التكت:", error);
    const code = error?.code ? ` (Discord ${error.code})` : "";
    const details = error?.rawError?.message || error?.message || "خطأ غير معروف";
    return interaction.editReply(`❌ ما قدرتش نفتح التكت${code}. السبب: **${details}**. تأكد من Manage Channels، وأن رتبة البوت أعلى من الرتب التي يتحكم فيها، وأن روم/كتالوج التكتات مش مقفول عليه.`).catch(() => {});
  }

  const ticketCfg = getGuildSettings(guild.id).ticket;
  const welcomeText = (isBuy ? ticketCfg.buyMessage : ticketCfg.supportMessage)
    .replaceAll("{user}", `${user}`).replaceAll("{server}", guild.name).replaceAll("{count}", String(guild.memberCount));
  const welcomeEmbed = new EmbedBuilder()
    .setColor(isBuy ? 0x2ecc71 : 0x3498db)
    .setTitle(isBuy ? `🛒 تذكرة شراء رقم ${number}` : `🛠️ تذكرة دعم فني رقم ${number}`)
    .setDescription(welcomeText)
    .addFields(
      { name: "🎫 رقم التذكرة", value: `#${number}`, inline: true },
      { name: "📌 نوع التذكرة", value: isBuy ? "شراء" : "دعم فني", inline: true },
      { name: "📥 الحالة", value: "بانتظار استلام فريق التكتات", inline: true }
    )
    .setTimestamp();

  try {
    const configuredStaffRoleId = ticketCfg.staffRoleId && guild.roles.cache.has(ticketCfg.staffRoleId)
      ? ticketCfg.staffRoleId
      : (guild.roles.cache.has(TICKET_STAFF_ROLE_ID) ? TICKET_STAFF_ROLE_ID : null);
    await ticketChannel.send({
      content: `${configuredStaffRoleId ? `<@&${configuredStaffRoleId}> ` : ""}🔔 تم فتح تذكرة جديدة رقم **#${number}**.`,
      embeds: [welcomeEmbed],
      components: [ticketButtons(guild.id)],
      allowedMentions: { roles: configuredStaffRoleId ? [configuredStaffRoleId] : [] }
    });

    await interaction.editReply(`✅ تم فتح تذكرتك بنجاح: <#${ticketChannel.id}>\nرقم التذكرة: **#${number}**\nيرجى الانتظار حتى يستلمها أحد أفراد فريق التكتات.`);

    await sendTicketLog(
      "🎫 فتح تذكرة جديدة",
      `**رقم التذكرة:** #${number}\n**النوع:** ${isBuy ? "شراء" : "دعم فني"}\n**صاحب التذكرة:** <@${user.id}>\n**الروم:** <#${ticketChannel.id}>`,
      0x2ecc71,
      interaction.guild.id
    );
  } catch (error) {
    console.error("خطأ في تجهيز رسالة التكت:", error);
    await ticketChannel.delete().catch(() => {});
    await interaction.editReply("❌ صار خطأ أثناء تجهيز التذكرة.");
  }
}

async function handleTicketButton(interaction) {
  const channel = interaction.channel;
  const member = interaction.member;
  const user = interaction.user;
  const info = getTicketInfo(channel);

  if (!info) return safeReply(interaction, "❌ هذا الروم مش تذكرة.");
  if (info.closed) return safeReply(interaction, "🔒 التذكرة مغلقة.");

  if (interaction.customId === "ticket_claim") {
    if (!isTicketStaff(member, interaction.guild.id)) return safeReply(interaction, "❌ استلام التكتات مخصص لفريق التكتات فقط.");
    if (info.claimerId !== "none") return safeReply(interaction, `⚠️ التذكرة استلمها بالفعل <@${info.claimerId}>.`);
    if (ticketClaimLocks.has(channel.id)) return safeReply(interaction, "⚠️ جاري استلام التذكرة من شخص آخر، حاول بعد قليل.");

    ticketClaimLocks.add(channel.id);
    try {
      const latestInfo = getTicketInfo(channel);
      if (!latestInfo || latestInfo.claimerId !== "none") {
        return safeReply(interaction, `⚠️ التذكرة استلمها بالفعل <@${latestInfo?.claimerId || "غير معروف"}>.`);
      }

      latestInfo.claimerId = user.id;
      await channel.setTopic(makeTicketTopic(latestInfo));

      await interaction.reply({
        embeds: [new EmbedBuilder()
          .setColor(0x2ecc71)
          .setTitle("📥 تم استلام التذكرة")
          .setDescription(`استلم التذكرة: ${user}\nرقم التذكرة: **#${info.number}**\nسيقوم هذا الإداري بمتابعة طلبك.`)
          .setTimestamp()]
      });

      await sendTicketLog(
        "📥 استلام تذكرة",
        `**رقم التذكرة:** #${info.number}\n**الإداري:** ${user}\n**الروم:** <#${channel.id}>`,
        0x2ecc71,
        interaction.guild.id
      );
    } finally {
      ticketClaimLocks.delete(channel.id);
    }
    return;
  }

  if (interaction.customId === "ticket_close") {
    const supportRoleId = getGuildSettings(interaction.guild.id).ticket.staffRoleId || TICKET_STAFF_ROLE_ID;
    if (!member?.roles?.cache?.has(supportRoleId)) {
      return safeReply(interaction, "❌ إغلاق التكتات مسموح لرتبة الدعم المحددة فقط.");
    }
    if (ticketCloseLocks.has(channel.id)) return safeReply(interaction, "⏳ جاري تجهيز سجل التذكرة بالفعل.");

    ticketCloseLocks.add(channel.id);
    await interaction.deferReply({ ephemeral: true });

    try {
      await channel.send({
        embeds: [new EmbedBuilder()
          .setColor(0xe74c3c)
          .setTitle("🔒 تم إغلاق التذكرة")
          .setDescription(`تم إغلاق التذكرة رقم **#${info.number}** بواسطة ${user}.\nجاري حفظ سجل المحادثة وإرساله إلى اللوق.`)
          .setTimestamp()]
      });

      const transcriptBuffer = await createTicketTranscript(channel, info);
      const guildLogSettings = getGuildSettings(channel.guild.id).logs;
      const ticketLogId = isLogEnabled(channel.guild.id, "tickets", "ticket_logs") ? guildLogSettings.categories?.tickets?.channelId : null;
      if (!ticketLogId) throw new Error("ما فيش روم لوق محدد لهذا السيرفر. فعّل الخيار 6: لوقات التكتات من /لوقات حتى ما يضيعش سجل المحادثة.");
      const logChannel = await client.channels.fetch(ticketLogId).catch(() => null);
      if (!logChannel || !logChannel.isTextBased() || logChannel.guildId !== channel.guild.id) throw new Error("روم لوق التكتات غير موجود أو مش تابع لنفس السيرفر.");

      const transcriptFile = new AttachmentBuilder(transcriptBuffer, { name: `ticket-${info.number}-transcript.html` });
      const logEmbed = new EmbedBuilder()
        .setColor(0xe74c3c)
        .setTitle("🔒 إغلاق تذكرة - سجل المحادثة")
        .setDescription(
          `**رقم التذكرة:** #${info.number}\n` +
          `**النوع:** ${info.type === "buy" ? "شراء" : "دعم فني"}\n` +
          `**صاحب التذكرة:** <@${info.ownerId}>\n` +
          `**استلمها:** ${info.claimerId === "none" ? "لم يستلمها أحد" : `<@${info.claimerId}>`}\n` +
          `**أغلقها:** <@${user.id}>\n` +
          `**عدد الرسائل:** ${transcriptBuffer.length > 0 ? "السجل مرفق بالأسفل" : "0"}\n` +
          `**اسم الروم:** ${channel.name}\n**آيدي الروم:** ${channel.id}\n\n📄 تم إرفاق سجل المحادثة الكامل في الملف.`
        )
        .setTimestamp();

      await logChannel.send({ embeds: [logEmbed], files: [transcriptFile] });
      await interaction.editReply(`✅ تم حفظ محادثة التذكرة **#${info.number}** في اللوق.\nسيتم حذف روم التذكرة الآن.`);
      await channel.delete("تم إغلاق التذكرة وحفظ سجل المحادثة");
    } catch (error) {
      console.error("خطأ أثناء حفظ سجل التكت:", error);
      await interaction.editReply("❌ ما قدرتش نحفظ سجل المحادثة أو نرسله للوق، لذلك خليت روم التذكرة موجود حتى ما تضيعش الرسائل. راجع صلاحيات البوت وحاول مرة ثانية.").catch(() => {});
    } finally {
      ticketCloseLocks.delete(channel.id);
    }
    return;
  }

  if (interaction.customId === "ticket_add") {
    if (user.id !== info.ownerId && !isTicketStaff(member, interaction.guild.id)) {
      return safeReply(interaction, "❌ صاحب التذكرة أو فريق التكتات فقط يقدروا يضيفوا أعضاء.");
    }

    const modal = new ModalBuilder().setCustomId("ticket_add_modal").setTitle("إضافة شخص إلى التذكرة");
    const input = new TextInputBuilder()
      .setCustomId("ticket_member_id")
      .setLabel("اكتب آيدي العضو أو منشنه")
      .setPlaceholder("مثال: 123456789012345678")
      .setStyle(TextInputStyle.Short)
      .setRequired(true)
      .setMaxLength(30);

    modal.addComponents(new ActionRowBuilder().addComponents(input));
    return interaction.showModal(modal);
  }

  if (interaction.customId === "ticket_call") {
    if (!isTicketStaff(member, interaction.guild.id)) return safeReply(interaction, "❌ استدعاء صاحب التذكرة مخصص لفريق التكتات.");

    await interaction.reply({
      content: `🔔 <@${info.ownerId}> فريق التكتات يستدعيك في تذكرتك رقم **#${info.number}**.\nيرجى الدخول والرد على استفسار الفريق.`,
      allowedMentions: { users: [info.ownerId] }
    });

    await sendTicketLog(
      "🔔 استدعاء صاحب تذكرة",
      `**رقم التذكرة:** #${info.number}\n**بواسطة:** ${user}\n**الروم:** <#${channel.id}>`,
      0x3498db,
      interaction.guild.id
    );
    return;
  }
}

async function handleTicketModal(interaction) {
  const info = getTicketInfo(interaction.channel);
  if (!info || info.closed) return safeReply(interaction, "❌ التذكرة غير متاحة.");
  if (interaction.user.id !== info.ownerId && !isTicketStaff(interaction.member, interaction.guild.id)) {
    return safeReply(interaction, "❌ ما عندكش صلاحية.");
  }

  const raw = interaction.fields.getTextInputValue("ticket_member_id").trim();
  const userId = raw.replace(/[<@!>]/g, "");
  if (!/^\d{17,20}$/.test(userId)) return safeReply(interaction, "❌ الآيدي غير صحيح. اكتب آيدي العضو بشكل صحيح.");

  const target = await interaction.guild.members.fetch(userId).catch(() => null);
  if (!target) return safeReply(interaction, "❌ العضو مش موجود في السيرفر.");

  await interaction.channel.permissionOverwrites.edit(target.id, {
    ViewChannel: true,
    SendMessages: true,
    ReadMessageHistory: true,
    AttachFiles: true
  });

  await interaction.reply({
    content: `➕ تم إضافة ${target} إلى التذكرة رقم **#${info.number}**.`,
    allowedMentions: { users: [target.id] }
  });

  await sendTicketLog(
    "➕ إضافة عضو إلى تذكرة",
    `**رقم التذكرة:** #${info.number}\n**العضو المضاف:** ${target}\n**بواسطة:** ${interaction.user}\n**الروم:** <#${interaction.channel.id}>`,
    0x3498db,
    interaction.guild.id
  );
}

// =====================================
// نظام الفويسات المؤقتة - TempVoice
// =====================================

function loadTempVoiceData() {
  try {
    if (fs.existsSync(TEMPVOICE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(TEMPVOICE_FILE, "utf8"));
      tempVoiceData = parsed && typeof parsed === "object" ? parsed : {};
    }
  } catch (error) {
    console.error("خطأ في تحميل بيانات الفويسات المؤقتة:", error);
    tempVoiceData = {};
  }
}

function saveTempVoiceData() {
  try {
    const temp = `${TEMPVOICE_FILE}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(tempVoiceData, null, 2), "utf8");
    fs.renameSync(temp, TEMPVOICE_FILE);
  } catch (error) {
    console.error("خطأ في حفظ بيانات الفويسات المؤقتة:", error);
  }
}

function getTempVoiceGuildData(guildId) {
  if (!tempVoiceData[guildId]) tempVoiceData[guildId] = { config: null, channels: {} };
  if (!tempVoiceData[guildId].channels) tempVoiceData[guildId].channels = {};
  return tempVoiceData[guildId];
}

function isTempVoiceOwner(member, record) {
  return Boolean(record && (record.ownerId === member.id || member.permissions.has(PermissionFlagsBits.Administrator) || hasAdmin(member)));
}function makeTempVoicePanel() {
  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle("🎛️ لوحة التحكم الموحدة للفويسات المؤقتة")
    .setDescription(
      "ادخل إلى رومك الصوتي المؤقت أولاً، ثم استعمل الأزرار الموجودة هنا للتحكم فيه.\n\n" +
      "📝 تغيير الاسم  •  👥 تحديد العدد\n" +
      "🔒 قفل وفتح  •  👻 إخفاء وإظهار\n" +
      "➕ السماح لعضو  •  👢 طرد عضو\n" +
      "👑 نقل الملكية  •  🗑️ حذف الروم\n\n" +
      "كل زر يتحكم في الروم المؤقت الذي أنت موجود فيه حالياً. اللوحة هذه مشتركة لكل الأعضاء ولكل الفويسات."
    )
    .setFooter({ text: "TempVoice • يتم حذف الروم تلقائياً عندما يصبح فارغاً" });

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("tv_rename").setLabel("تغيير الاسم").setEmoji("📝").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("tv_limit").setLabel("العدد").setEmoji("👥").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("tv_lock").setLabel("قفل").setEmoji("🔒").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("tv_unlock").setLabel("فتح").setEmoji("🔓").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("tv_hide").setLabel("إخفاء").setEmoji("👻").setStyle(ButtonStyle.Secondary)
  );
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("tv_show").setLabel("إظهار").setEmoji("👁️").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("tv_permit").setLabel("سماح لعضو").setEmoji("➕").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId("tv_kick").setLabel("طرد عضو").setEmoji("👢").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId("tv_transfer").setLabel("نقل الملكية").setEmoji("👑").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("tv_claim").setLabel("استلام الملكية").setEmoji("🙋").setStyle(ButtonStyle.Success)
  );
  const row3 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("tv_delete").setLabel("حذف الروم").setEmoji("🗑️").setStyle(ButtonStyle.Danger)
  );
  return { embeds: [embed], components: [row1, row2, row3] };
}

async function postTempVoicePanel(guild) {
  const data = getTempVoiceGuildData(guild.id);
  const config = data.config;
  const panelChannelId = config?.panelChannelId;
  if (!panelChannelId) return null;

  const panelChannel = await guild.channels.fetch(panelChannelId).catch(() => null);
  if (!panelChannel || !panelChannel.isTextBased()) return null;

  // Reuse the one saved panel whenever possible.
  if (config.panelMessageId) {
    const saved = await panelChannel.messages.fetch(config.panelMessageId).catch(() => null);
    if (saved) {
      await saved.edit(makeTempVoicePanel()).catch(() => {});
      return saved;
    }
  }

  // Recover a previous shared panel after a restart or missing saved ID.
  const recent = await panelChannel.messages.fetch({ limit: 100 }).catch(() => null);
  const existingShared = recent?.find(message =>
    message.author.id === client.user.id &&
    message.embeds.some(embed => embed.title === "🎛️ لوحة التحكم الموحدة للفويسات المؤقتة")
  );
  if (existingShared) {
    config.panelMessageId = existingShared.id;
    config.panelChannelId = panelChannel.id;
    saveTempVoiceData();
    await existingShared.edit(makeTempVoicePanel()).catch(() => {});
    return existingShared;
  }

  // Remove old per-room panels from the previous version so only one remains.
  if (recent) {
    for (const message of recent.values()) {
      if (message.author.id !== client.user.id) continue;
      const oldPerRoomPanel = message.embeds.some(embed => embed.title === "🎛️ لوحة التحكم في الروم المؤقت");
      const oldPanelNotice = (message.content || "").startsWith("🎙️ روم مؤقت جديد:");
      if (oldPerRoomPanel || oldPanelNotice) {
        await message.delete().catch(() => {});
      }
    }
  }

  const sent = await panelChannel.send(makeTempVoicePanel());
  config.panelMessageId = sent.id;
  config.panelChannelId = panelChannel.id;
  saveTempVoiceData();
  return sent;
}

async function createTempVoice(member) {
  const guild = member.guild;
  const data = getTempVoiceGuildData(guild.id);
  const config = data.config;
  if (!config || member.user.bot) return;
  if (tempVoiceCreating.has(member.id)) return;
  tempVoiceCreating.add(member.id);

  try {
    const category = await guild.channels.fetch(config.categoryId).catch(() => null);
    if (!category || category.type !== ChannelType.GuildCategory) {
      console.error(`تصنيف TempVoice غير موجود في ${guild.name}`);
      return;
    }

    const active = Object.values(data.channels).find(x => x.ownerId === member.id);
    if (active) {
      const existing = await guild.channels.fetch(active.channelId).catch(() => null);
      if (existing) {
        await member.voice.setChannel(existing).catch(() => {});
        return;
      }
      delete data.channels[active.channelId];
    }

    const channelName = `${member.displayName}・روم` .slice(0, 100);
    const channel = await guild.channels.create({
      name: channelName,
      type: ChannelType.GuildVoice,
      parent: category.id,
      userLimit: 0,
      permissionOverwrites: [
        { id: guild.roles.everyone.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect] },
        { id: member.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.ManageChannels] }
      ],
      reason: `TempVoice room for ${member.user.tag}`
    });

    data.channels[channel.id] = {
      channelId: channel.id,
      ownerId: member.id,
      createdAt: Date.now(),
      locked: false,
      hidden: false
    };
    saveTempVoiceData();

    await member.voice.setChannel(channel).catch(async error => {
      console.error("تعذر نقل العضو إلى رومه المؤقت:", error);
      await channel.delete("تعذر نقل صاحب الروم إليه").catch(() => {});
      delete data.channels[channel.id];
      saveTempVoiceData();
    });
  } catch (error) {
    console.error("خطأ في إنشاء روم مؤقت:", error);
  } finally {
    tempVoiceCreating.delete(member.id);
  }
}

async function deleteTempVoice(guild, channelId, reason = "انتهى استخدام الروم المؤقت") {
  const data = getTempVoiceGuildData(guild.id);
  const record = data.channels[channelId];
  if (!record) return;
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  delete data.channels[channelId];
  saveTempVoiceData();
  if (channel) await channel.delete(reason).catch(error => console.error("تعذر حذف الروم المؤقت:", error));
}

async function handleTempVoiceButton(interaction) {
  const action = interaction.customId;
  const data = getTempVoiceGuildData(interaction.guild.id);
  const voiceChannel = interaction.member.voice?.channel;

  if (!voiceChannel) {
    return safeReply(interaction, "❌ ادخل رومك الصوتي المؤقت أولاً، وبعدها استعمل لوحة التحكم المشتركة.");
  }

  const channelId = voiceChannel.id;
  const record = data.channels[channelId];
  if (!record) return safeReply(interaction, "❌ الروم اللي أنت فيه مش روم مؤقت تابع للبوت.");

  const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
  if (!channel || channel.type !== ChannelType.GuildVoice) {
    delete data.channels[channelId];
    saveTempVoiceData();
    return safeReply(interaction, "❌ الروم المؤقت لم يعد موجوداً.");
  }

  if (action === "tv_claim") {
    if (channel.members.has(record.ownerId)) return safeReply(interaction, "❌ المالك الحالي ما زال داخل الروم.");
    if (!channel.members.has(interaction.user.id)) return safeReply(interaction, "❌ لازم تكون داخل الروم باش تستلم ملكيته.");
    record.ownerId = interaction.user.id;
    await channel.permissionOverwrites.edit(interaction.user.id, {
      ViewChannel: true, Connect: true, ManageChannels: true
    });
    saveTempVoiceData();
    return safeReply(interaction, "👑 تم استلام ملكية الروم بنجاح.");
  }

  if (!isTempVoiceOwner(interaction.member, record)) {
    return safeReply(interaction, "❌ لوحة التحكم للمالك أو الإدارة فقط.");
  }

  if (action === "tv_lock" || action === "tv_unlock") {
    const locked = action === "tv_lock";
    await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, { Connect: locked ? false : null });
    record.locked = locked;
    saveTempVoiceData();
    return safeReply(interaction, locked ? "🔒 تم قفل الروم." : "🔓 تم فتح الروم.");
  }
  if (action === "tv_hide" || action === "tv_show") {
    const hidden = action === "tv_hide";
    await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, { ViewChannel: hidden ? false : null });
    record.hidden = hidden;
    saveTempVoiceData();
    return safeReply(interaction, hidden ? "👻 تم إخفاء الروم." : "👁️ تم إظهار الروم.");
  }
  if (["tv_rename", "tv_limit", "tv_permit", "tv_kick", "tv_transfer"].includes(action)) {
    const titles = {
      tv_rename: ["تغيير اسم الروم", "اكتب الاسم الجديد"],
      tv_limit: ["تغيير عدد الأعضاء", "اكتب العدد من 0 إلى 99 (0 يعني بدون حد)"],
      tv_permit: ["السماح لعضو", "اكتب آيدي العضو أو منشنه"],
      tv_kick: ["طرد عضو من الروم", "اكتب آيدي العضو أو منشنه"],
      tv_transfer: ["نقل ملكية الروم", "اكتب آيدي العضو الموجود داخل الروم أو منشنه"]
    };
    const [title, label] = titles[action];
    const modal = new ModalBuilder()
      .setCustomId(`tv_modal:${action.slice(3)}:${channelId}`)
      .setTitle(title)
      .addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId("tv_value").setLabel(label).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(action === "tv_rename" ? 100 : 25)
      ));
    return interaction.showModal(modal);
  }
  if (action === "tv_delete") {
    await interaction.reply({ content: "🗑️ جاري حذف الروم المؤقت.", ephemeral: true });
    return deleteTempVoice(interaction.guild, channelId, "حذف بواسطة مالك الروم");
  }
}

async function handleTempVoiceModal(interaction) {
  const [, action, channelId] = interaction.customId.split(":");
  const data = getTempVoiceGuildData(interaction.guild.id);
  const record = data.channels[channelId];
  const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
  if (!record || !channel || channel.type !== ChannelType.GuildVoice) {
    return safeReply(interaction, "❌ الروم المؤقت لم يعد موجوداً.");
  }
  if (interaction.member.voice?.channelId !== channelId) {
    return safeReply(interaction, "❌ لازم تبقى داخل نفس الروم المؤقت لتنفيذ التعديل.");
  }
  if (!isTempVoiceOwner(interaction.member, record)) return safeReply(interaction, "❌ ما عندكش صلاحية للتحكم في الروم.");
  const raw = interaction.fields.getTextInputValue("tv_value").trim();

  if (action === "rename") {
    if (!raw || raw.length > 100) return safeReply(interaction, "❌ الاسم غير صالح.");
    await channel.setName(raw);
    return safeReply(interaction, "✅ تم تغيير اسم الروم.");
  }
  if (action === "limit") {
    if (!/^\d+$/.test(raw) || Number(raw) > 99) return safeReply(interaction, "❌ اكتب رقماً من 0 إلى 99.");
    await channel.setUserLimit(Number(raw));
    return safeReply(interaction, Number(raw) === 0 ? "✅ تم إلغاء حد الأعضاء." : `✅ الحد الأقصى الآن ${raw} أعضاء.`);
  }

  const userId = raw.replace(/[<@!>]/g, "");
  if (!/^\d{17,20}$/.test(userId)) return safeReply(interaction, "❌ آيدي العضو غير صحيح.");
  const target = await interaction.guild.members.fetch(userId).catch(() => null);
  if (!target || target.user.bot) return safeReply(interaction, "❌ العضو غير موجود أو غير صالح.");

  if (action === "permit") {
    await channel.permissionOverwrites.edit(target.id, { ViewChannel: true, Connect: true });
    return safeReply(interaction, `✅ تم السماح لـ ${target} بدخول الروم.`);
  }
  if (action === "kick") {
    if (!target.voice.channelId || target.voice.channelId !== channel.id) return safeReply(interaction, "❌ العضو مش داخل رومك.");
    if (target.id === record.ownerId) return safeReply(interaction, "❌ ما تقدرش تطرد مالك الروم.");
    await target.voice.disconnect("تم إخراجه من الروم المؤقت بواسطة المالك");
    return safeReply(interaction, `👢 تم إخراج ${target} من الروم.`);
  }
  if (action === "transfer") {
    if (!channel.members.has(target.id)) return safeReply(interaction, "❌ العضو لازم يكون داخل الروم أولاً.");
    const oldOwnerId = record.ownerId;
    record.ownerId = target.id;
    await channel.permissionOverwrites.edit(target.id, {
      ViewChannel: true, Connect: true, ManageChannels: true
    });
    if (oldOwnerId !== target.id) {
      await channel.permissionOverwrites.delete(oldOwnerId).catch(() => {});
    }
    saveTempVoiceData();
    await interaction.reply({ content: `👑 تم نقل ملكية الروم إلى ${target}.`, ephemeral: true });
    return;
  }
}

client.on("voiceStateUpdate", async (oldState, newState) => {
  try {
    const guild = newState.guild || oldState.guild;
    const data = getTempVoiceGuildData(guild.id);

    // انضمام العضو إلى قناة الإنشاء
    if (newState.channelId && data.config && newState.channelId === data.config.creatorChannelId && !newState.member.user.bot) {
      await createTempVoice(newState.member);
    }

    // معالجة خروج عضو من روم مؤقت
    if (oldState.channelId && data.channels[oldState.channelId]) {
      const record = data.channels[oldState.channelId];
      const oldChannel = oldState.channel;
      if (record.ownerId === oldState.id && oldChannel) {
        const nextOwner = oldChannel.members.find(m => !m.user.bot && m.id !== oldState.id);
        if (nextOwner) {
          record.ownerId = nextOwner.id;
          await oldChannel.permissionOverwrites.edit(nextOwner.id, {
            ViewChannel: true, Connect: true, ManageChannels: true
          }).catch(() => {});
          saveTempVoiceData();
        }
      }
      if (!oldChannel || oldChannel.members.size === 0) {
        const timerKey = `${guild.id}:${oldState.channelId}`;
        if (tempVoiceDeleteTimers.has(timerKey)) clearTimeout(tempVoiceDeleteTimers.get(timerKey));
        const timer = setTimeout(async () => {
          tempVoiceDeleteTimers.delete(timerKey);
          const fresh = await guild.channels.fetch(oldState.channelId).catch(() => null);
          if (fresh && fresh.type === ChannelType.GuildVoice && fresh.members.size === 0) {
            await deleteTempVoice(guild, oldState.channelId);
          }
        }, 10000);
        tempVoiceDeleteTimers.set(timerKey, timer);
      }
    }

    // لو رجع شخص للروم قبل انتهاء مهلة الحذف، نلغي الحذف
    if (newState.channelId && data.channels[newState.channelId]) {
      const timerKey = `${guild.id}:${newState.channelId}`;
      if (tempVoiceDeleteTimers.has(timerKey)) {
        clearTimeout(tempVoiceDeleteTimers.get(timerKey));
        tempVoiceDeleteTimers.delete(timerKey);
      }
    }
  } catch (error) {
    console.error("خطأ في نظام TempVoice:", error);
  }
});

async function cleanupTempVoiceOnStartup() {
  for (const [guildId, data] of Object.entries(tempVoiceData)) {
    const guild = client.guilds.cache.get(guildId);
    if (!guild || !data.channels) continue;
    for (const channelId of Object.keys(data.channels)) {
      const channel = await guild.channels.fetch(channelId).catch(() => null);
      if (!channel || channel.type !== ChannelType.GuildVoice) {
        delete data.channels[channelId];
      } else if (channel.members.size === 0) {
        await channel.delete("تنظيف روم مؤقت فارغ بعد إعادة تشغيل البوت").catch(() => {});
        delete data.channels[channelId];
      }
    }
  }
  saveTempVoiceData();
}

// =====================================
// تسجيل أوامر السلاش
// =====================================

const commands = [
  new SlashCommandBuilder()
    .setName("اعدادات")
    .setDescription("إعدادات NEXUS الخاصة بالسيرفر")
    .addSubcommand(sub => sub.setName("الوان").setDescription("إعداد لوحة الألوان والرُتب والروم")
      .addChannelOption(o => o.setName("الروم").setDescription("الروم الذي تُرسل فيه لوحة الألوان").addChannelTypes(ChannelType.GuildText).setRequired(true))
      .addRoleOption(o => o.setName("لون1").setDescription("رتبة اللون الأول").setRequired(true))
      .addRoleOption(o => o.setName("لون2").setDescription("رتبة اللون الثاني").setRequired(false))
      .addRoleOption(o => o.setName("لون3").setDescription("رتبة اللون الثالث").setRequired(false))
      .addRoleOption(o => o.setName("لون4").setDescription("رتبة اللون الرابع").setRequired(false))
      .addRoleOption(o => o.setName("لون5").setDescription("رتبة اللون الخامس").setRequired(false))
      .addRoleOption(o => o.setName("لون6").setDescription("رتبة اللون السادس").setRequired(false))
      .addRoleOption(o => o.setName("لون7").setDescription("رتبة اللون السابع").setRequired(false))
      .addRoleOption(o => o.setName("لون8").setDescription("رتبة اللون الثامن").setRequired(false))
      .addRoleOption(o => o.setName("لون9").setDescription("رتبة اللون التاسع").setRequired(false))
      .addRoleOption(o => o.setName("لون10").setDescription("رتبة اللون العاشر").setRequired(false))
      .addRoleOption(o => o.setName("لون11").setDescription("رتبة اللون الحادي عشر").setRequired(false))
      .addRoleOption(o => o.setName("لون12").setDescription("رتبة اللون الثاني عشر").setRequired(false)))
    .addSubcommand(sub => sub.setName("رتب_تلقائية").setDescription("إدارة الرتب التي تُعطى للأعضاء الجدد")
      .addStringOption(o => o.setName("الإجراء").setDescription("إضافة أو حذف أو عرض أو مسح الكل").setRequired(true)
        .addChoices({name:"إضافة رتبة",value:"add"},{name:"حذف رتبة",value:"remove"},{name:"عرض الرتب",value:"list"},{name:"مسح كل الرتب",value:"clear"}))
      .addRoleOption(o => o.setName("الرتبة").setDescription("الرتبة التلقائية").setRequired(false)))
    .addSubcommand(sub => sub.setName("ردود_تلقائية").setDescription("إدارة الردود التلقائية في الشات")
      .addStringOption(o => o.setName("الإجراء").setDescription("إضافة أو حذف أو عرض الردود").setRequired(true)
        .addChoices({name:"إضافة رد",value:"add"},{name:"حذف رد",value:"remove"},{name:"عرض الردود",value:"list"},{name:"مسح كل الردود",value:"clear"}))
      .addStringOption(o => o.setName("الكلمة").setDescription("الكلمة أو العبارة التي تفعّل الرد (مطابقة كاملة)").setRequired(false).setMaxLength(100))
      .addStringOption(o => o.setName("الرد").setDescription("الرسالة التي سيرد بها البوت").setRequired(false).setMaxLength(1800)))
    .addSubcommand(sub => sub.setName("ترحيب").setDescription("إعداد الترحيب")
      .addChannelOption(o => o.setName("الروم").setDescription("روم الترحيب").addChannelTypes(ChannelType.GuildText).setRequired(true))
      .addStringOption(o => o.setName("الرسالة").setDescription("استخدم {user} و {server} و {count}").setMaxLength(1000).setRequired(false)))
    .addSubcommand(sub => sub.setName("سماح").setDescription("السماح لعضو أو رتبة باستعمال جميع أوامر البوت")
      .addStringOption(o => o.setName("الإجراء").setDescription("سماح أو منع أو إزالة").setRequired(true)
        .addChoices({name:"سماح لكل الأوامر",value:"allow"},{name:"منع من كل الأوامر",value:"deny"},{name:"إزالة القاعدة",value:"clear"}))
      .addUserOption(o => o.setName("عضو").setDescription("عضو محدد").setRequired(false))
      .addRoleOption(o => o.setName("الرتبة").setDescription("رتبة محددة").setRequired(false)))
    .addSubcommand(sub => sub.setName("صلاحيات").setDescription("تحديد من يستعمل أمراً واحداً")
      .addStringOption(o => o.setName("الأمر").setDescription("اسم أمر السلاش بدون /").setRequired(true).setMaxLength(32))
      .addStringOption(o => o.setName("الإجراء").setDescription("سماح أو منع أو إزالة القاعدة").setRequired(true)
        .addChoices({name:"سماح",value:"allow"},{name:"منع",value:"deny"},{name:"إزالة",value:"clear"}))
      .addUserOption(o => o.setName("عضو").setDescription("عضو محدد").setRequired(false))
      .addRoleOption(o => o.setName("الرتبة").setDescription("رتبة محددة").setRequired(false)))
    .addSubcommand(sub => sub.setName("تكت").setDescription("فتح لوحة التحكم الكاملة في إعدادات التكتات")
      .addAttachmentOption(o => o.setName("صورة").setDescription("ارفع صورة تظهر في لوحة التكتات (اختياري)؛ PNG أو JPG أو WEBP أو GIF").setRequired(false)))
    .addSubcommand(sub => sub.setName("سجن").setDescription("إعداد الرومات التي يقدر السجين يشوفها")
      .addStringOption(o => o.setName("الإجراء").setDescription("إضافة أو حذف أو عرض أو مسح الرومات المسموحة").setRequired(true)
        .addChoices({name:"إضافة روم مسموح",value:"add"},{name:"حذف روم مسموح",value:"remove"},{name:"عرض الرومات",value:"list"},{name:"مسح القائمة",value:"clear"}))
      .addChannelOption(o => o.setName("الروم").setDescription("الروم المراد إضافته أو حذفه").addChannelTypes(ChannelType.GuildText, ChannelType.GuildVoice, ChannelType.GuildAnnouncement, ChannelType.GuildCategory, ChannelType.GuildForum, ChannelType.GuildStageVoice).setRequired(false)))
    .addSubcommand(sub => sub.setName("عرض").setDescription("عرض إعدادات السيرفر"))
    .addSubcommand(sub => sub.setName("تقييم").setDescription("إعداد روم واختصار نظام التقييم")),
  new SlashCommandBuilder().setName("تقييم").setDescription("نشر لوحة تقييم الإداريين في الروم المحدد"),
  new SlashCommandBuilder().setName("إضافة_إيموجي").setDescription("إضافة إيموجي واحد من سيرفر آخر")
    .addStringOption(o => o.setName("الإيموجي").setDescription("اسم الإيموجي أو آيديه أو منشنه").setRequired(true).setMaxLength(100)),
  new SlashCommandBuilder().setName("إضافة_إيموجيات").setDescription("إضافة حتى 12 إيموجي دفعة واحدة")
    .addStringOption(o => o.setName("الإيموجيات").setDescription("اكتب أسماء أو آيديات أو منشنات الإيموجيات وافصل بينها بمسافة").setRequired(true).setMaxLength(1500)),
  new SlashCommandBuilder().setName("رصيدي").setDescription("عرض رصيدك في محفظة السيرفر بالدينار الليبي"),
  new SlashCommandBuilder().setName("تحويل").setDescription("تحويل رصيد إلى عضو آخر")
    .addUserOption(o => o.setName("العضو").setDescription("العضو المستلم").setRequired(true))
    .addNumberOption(o => o.setName("المبلغ").setDescription("المبلغ بالدينار الليبي").setMinValue(0.001).setMaxValue(1000000000).setRequired(true)),
  new SlashCommandBuilder().setName("إضافة_رصيد").setDescription("إضافة رصيد إلى محفظة عضو (للمصرح لهم فقط)")
    .addUserOption(o => o.setName("العضو").setDescription("العضو المستلم").setRequired(true))
    .addNumberOption(o => o.setName("المبلغ").setDescription("المبلغ بالدينار الليبي").setMinValue(0.001).setMaxValue(1000000000).setRequired(true)),
  new SlashCommandBuilder().setName("خصم").setDescription("خصم رصيد من محفظة عضو (للمصرح لهم فقط)")
    .addUserOption(o => o.setName("العضو").setDescription("العضو الذي سيُخصم منه").setRequired(true))
    .addNumberOption(o => o.setName("المبلغ").setDescription("المبلغ بالدينار الليبي").setMinValue(0.001).setMaxValue(1000000000).setRequired(true)),
  new SlashCommandBuilder().setName("لوقات").setDescription("لوحة تفعيل وإعداد جميع لوقات السيرفر"),
  new SlashCommandBuilder().setName("دخول").setDescription("دخول البوت للروم الصوتي"),
  new SlashCommandBuilder().setName("خروج").setDescription("إخراج البوت من الروم الصوتي"),

  new SlashCommandBuilder()
    .setName("باند").setDescription("حظر عضو")
    .addUserOption(o => o.setName("عضو").setDescription("العضو").setRequired(true))
    .addStringOption(o => o.setName("السبب").setDescription("سبب الحظر").setRequired(false)),

  new SlashCommandBuilder()
    .setName("فك_باند").setDescription("فك حظر عضو")
    .addStringOption(o => o.setName("ايدي").setDescription("ايدي العضو").setRequired(true)),

  new SlashCommandBuilder()
    .setName("تايم").setDescription("إعطاء تايم أوت لعضو")
    .addUserOption(o => o.setName("عضو").setDescription("العضو").setRequired(true))
    .addStringOption(o => o.setName("المدة").setDescription("مثال: 30m أو 2h أو 1d").setRequired(true))
    .addStringOption(o => o.setName("السبب").setDescription("سبب التايم").setRequired(false)),

  new SlashCommandBuilder()
    .setName("فك_تايم").setDescription("إزالة التايم أوت")
    .addUserOption(o => o.setName("عضو").setDescription("العضو").setRequired(true)),

  new SlashCommandBuilder()
    .setName("مسح").setDescription("مسح رسائل من الشات")
    .addIntegerOption(o => o.setName("العدد").setDescription("عدد الرسائل من 1 إلى 100").setMinValue(1).setMaxValue(100).setRequired(true)),

  new SlashCommandBuilder().setName("روليت").setDescription("بدء لعبة الروليت"),
  new SlashCommandBuilder().setName("الوان").setDescription("إرسال لوحة الألوان"),
  new SlashCommandBuilder().setName("سجن").setDescription("سجن عضو وإخفاء الرومات عنه")
    .addUserOption(o => o.setName("عضو").setDescription("العضو المراد سجنه").setRequired(true))
    .addStringOption(o => o.setName("سبب").setDescription("سبب السجن (اختياري)").setRequired(false).setMaxLength(500)),
  new SlashCommandBuilder().setName("فك_سجن").setDescription("فك السجن عن عضو")
    .addUserOption(o => o.setName("عضو").setDescription("العضو المراد فك سجنه").setRequired(true)),
  new SlashCommandBuilder().setName("تحدث_باسم_بوت").setDescription("إرسال رسالة في الشات باسم NEXUS")
    .addStringOption(o => o.setName("الرسالة").setDescription("الرسالة التي سيرسلها البوت").setRequired(true).setMaxLength(2000)),

  new SlashCommandBuilder()
    .setName("رول").setDescription("إعطاء رتبة لعضو")
    .addUserOption(o => o.setName("عضو").setDescription("العضو").setRequired(true))
    .addRoleOption(o => o.setName("الرتبة").setDescription("الرتبة").setRequired(true)),
  new SlashCommandBuilder()
    .setName("رولات").setDescription("إعطاء عدة رتب لعضو")
    .addUserOption(o => o.setName("عضو").setDescription("العضو").setRequired(true))
    .addRoleOption(o => o.setName("رتبة1").setDescription("الرتبة الأولى").setRequired(true))
    .addRoleOption(o => o.setName("رتبة2").setDescription("الرتبة الثانية").setRequired(false))
    .addRoleOption(o => o.setName("رتبة3").setDescription("الرتبة الثالثة").setRequired(false))
    .addRoleOption(o => o.setName("رتبة4").setDescription("الرتبة الرابعة").setRequired(false))
    .addRoleOption(o => o.setName("رتبة5").setDescription("الرتبة الخامسة").setRequired(false)),

  new SlashCommandBuilder().setName("قفل").setDescription("قفل الشات"),
  new SlashCommandBuilder().setName("فتح").setDescription("فتح الشات"),

  new SlashCommandBuilder()
    .setName("اسم").setDescription("تغيير اسم عضو")
    .addUserOption(o => o.setName("عضو").setDescription("العضو").setRequired(true))
    .addStringOption(o => o.setName("الاسم").setDescription("الاسم الجديد").setRequired(true)),

  new SlashCommandBuilder()
    .setName("فويس_اعداد")
    .setDescription("إعداد نظام الفويسات المؤقتة")
    .addChannelOption(o => o.setName("روم_الانشاء").setDescription("الروم الذي ينشئ روم مؤقت عند دخوله").addChannelTypes(ChannelType.GuildVoice).setRequired(true))
    .addChannelOption(o => o.setName("التصنيف").setDescription("التصنيف الذي ستنشأ داخله الرومات").addChannelTypes(ChannelType.GuildCategory).setRequired(true))
    .addChannelOption(o => o.setName("قناة_اللوحة").setDescription("القناة النصية التي تظهر فيها لوحات التحكم").addChannelTypes(ChannelType.GuildText).setRequired(true)),

  new SlashCommandBuilder()
    .setName("اختصارات")
    .setDescription("إدارة اختصارات أوامر الشات")
    .addSubcommand(sub => sub.setName("إضافة").setDescription("إضافة عدة اختصارات لأمر واحد دفعة واحدة")
      .addStringOption(o => o.setName("الاختصارات").setDescription("اكتب الاختصارات وافصل بينها بفاصلة أو مسافة").setRequired(true).setMaxLength(500))
      .addStringOption(o => o.setName("الأمر").setDescription("الأمر الأصلي الذي سترتبط به كل الاختصارات").setRequired(true).setAutocomplete(true)))
    .addSubcommand(sub => sub.setName("حذف").setDescription("حذف اختصار")
      .addStringOption(o => o.setName("الاختصار").setDescription("الاختصار المراد حذفه").setRequired(true).setMaxLength(32)))
    .addSubcommand(sub => sub.setName("عرض").setDescription("عرض كل الاختصارات")),

  new SlashCommandBuilder()
    .setName("afk")
    .setDescription("تفعيل وضع الغياب")
    .addStringOption(o => o.setName("reason").setDescription("سبب الغياب").setRequired(true).setMaxLength(200))
].map(command => command.toJSON());

// =====================================
// تسجيل الأوامر
// =====================================

async function registerCommands() {
  const rest = new REST({ version: "10" }).setToken(TOKEN);
  try {
    console.log("⏳ جاري تسجيل أوامر البوت...");
    await rest.put(Routes.applicationCommands(CLIENT_ID), { body: commands });
    console.log("✅ تم تسجيل أوامر البوت");
  } catch (error) {
    console.error("❌ خطأ تسجيل الأوامر:", error);
  }
}

// =====================================
// الدخول والخروج الصوتي
// =====================================

async function voiceJoin(interaction) {
  const voiceChannel = interaction.member.voice.channel;
  if (!voiceChannel) return safeReply(interaction, "❌ لازم تكون داخل روم صوتي أولاً.");

  try {
    joinVoiceChannel({
      channelId: voiceChannel.id,
      guildId: interaction.guild.id,
      adapterCreator: interaction.guild.voiceAdapterCreator,
      selfMute: true,
      selfDeaf: true
    });
    return safeReply(interaction, `✅ دخلت الروم الصوتي: ${voiceChannel.name}`);
  } catch (error) {
    console.error(error);
    return safeReply(interaction, "❌ ما قدرتش ندخل للروم الصوتي.");
  }
}

async function voiceLeave(interaction) {
  const connection = getVoiceConnection(interaction.guild.id);
  if (!connection) return safeReply(interaction, "❌ البوت مش داخل أي روم صوتي.");
  connection.destroy();
  return safeReply(interaction, "✅ طلعت من الروم الصوتي.");
}

// =====================================
// لوحة الألوان
// =====================================

function getGuildColorRoles(guild) {
  const cfg = getGuildSettings(guild.id);
  const ids = cfg.colors?.roleIds || [];
  return ids.map(id => guild.roles.cache.get(id)).filter(Boolean).map(role => ({ id: role.id, name: role.name }));
}

function colorButtonRows(guild) {
  const roles = getGuildColorRoles(guild);
  const rows = [];
  for (let i = 0; i < roles.length; i += 5) {
    const row = new ActionRowBuilder();
    roles.slice(i, i + 5).forEach((role, index) => {
      const number = i + index;
      row.addComponents(new ButtonBuilder().setCustomId(`color_role_${number}`).setLabel(role.name.slice(0, 80)).setStyle(ButtonStyle.Secondary));
    });
    rows.push(row);
  }
  return rows;
}

async function sendColorPanel(channel) {
  const roles = getGuildColorRoles(channel.guild);
  if (!roles.length) throw new Error("لم يتم إعداد رتب الألوان لهذا السيرفر");
  const embed = makeEmbed(
    "🎨 اختر لونك",
    "اضغط على اللون اللي تبيه، وتقدر تختار لون واحد فقط.\n\nكل ضغطة تبدل لونك السابق باللون الجديد.",
    0x9b59b6
  );
  await channel.send({ embeds: [embed], components: colorButtonRows(channel.guild) });
}

// =====================================
// إنشاء صورة عجلة الروليت
// =====================================

async function canvasToBuffer(canvas) {
  return new Promise((resolve, reject) => {
    const stream = new PassThrough();
    const chunks = [];
    stream.on("data", chunk => chunks.push(chunk));
    stream.on("end", () => resolve(Buffer.concat(chunks)));
    stream.on("error", reject);
    PImage.encodePNGToStream(canvas, stream).catch(reject);
  });
}

async function makeWheelImage(count) {
  const size = 650;
  const canvas = PImage.make(size, size);
  const ctx = canvas.getContext("2d");
  const cx = size / 2;
  const cy = size / 2;
  const radius = 270;

  ctx.fillStyle = "#171923";
  ctx.fillRect(0, 0, size, size);

  const colors = ["#ff4757", "#3742fa", "#2ed573", "#ffa502", "#a55eea", "#1e90ff", "#ff6b81", "#2f3542"];
  const total = Math.max(count, 1);
  const angle = (Math.PI * 2) / total;

  for (let i = 0; i < total; i++) {
    const start = -Math.PI / 2 + i * angle;
    const end = start + angle;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, start, end);
    ctx.closePath();
    ctx.fillStyle = colors[i % colors.length];
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, 55, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.fillStyle = "#171923";
  ctx.font = "bold 28pt Arial";
  ctx.textAlign = "center";
  ctx.fillText("ROULETTE", cx, cy + 10);

  ctx.beginPath();
  ctx.moveTo(cx - 20, 20);
  ctx.lineTo(cx + 20, 20);
  ctx.lineTo(cx, 65);
  ctx.closePath();
  ctx.fillStyle = "#ffffff";
  ctx.fill();

  return canvasToBuffer(canvas);
}

// =====================================
// نظام الروليت
// =====================================

async function startRoulette(channel, hostId) {
  if (rouletteSessions.has(channel.id)) return channel.send("❌ فيه لعبة روليت شغالة بالفعل في هذا الشات.");

  const session = {
    channelId: channel.id,
    guildId: channel.guild.id,
    hostId,
    players: new Map(),
    started: false,
    finished: false,
    chooserId: null,
    message: null
  };
  rouletteSessions.set(channel.id, session);

  try {
    const joinButton = new ButtonBuilder()
      .setCustomId(`roulette_join_${channel.id}`)
      .setLabel("🎟️ دخول الروليت")
      .setStyle(ButtonStyle.Success);
    const row = new ActionRowBuilder().addComponents(joinButton);
    const embed = makeEmbed(
      "🎡 لعبة الروليت",
      "اضغط على زر الدخول للمشاركة!\n\n👥 الحد الأقصى: 25 لاعب\n⏳ وقت التسجيل: 30 ثانية\n🎯 بعد انتهاء التسجيل تبدأ جولات الإقصاء.",
      0x5865f2
    );
    const message = await channel.send({ embeds: [embed], components: [row] });
    session.message = message;

    // مؤقت واضح ومضمون؛ وأي خطأ ينهي الجلسة بدل تركها معلّقة.
    setTimeout(async () => {
      const current = rouletteSessions.get(channel.id);
      if (current !== session || current.finished) return;
      current.started = true;
      try { await message.edit({ components: [] }); } catch (error) { console.error("تعذر إغلاق تسجيل الروليت:", error); }

      if (current.players.size === 0) {
        current.finished = true;
        rouletteSessions.delete(channel.id);
        await channel.send("❌ انتهى التسجيل وما شارك حتى لاعب. تم إلغاء الروليت.").catch(() => {});
        return;
      }
      try {
        await channel.send(`🎡 انتهى التسجيل! عدد المشاركين: **${current.players.size}**\nبدأت عجلة الروليت!`);
        await runRouletteRounds(current);
      } catch (error) {
        console.error("خطأ أثناء تشغيل جولات الروليت:", error);
        await channel.send("⚠️ صار خطأ أثناء تشغيل الروليت وتم إنهاء الجولة. جرّب تبدأ لعبة جديدة.").catch(() => {});
        current.finished = true;
        rouletteSessions.delete(channel.id);
      }
    }, 30000);
    return message;
  } catch (error) {
    rouletteSessions.delete(channel.id);
    console.error("تعذر بدء الروليت:", error);
    throw error;
  }
}

async function runRouletteRounds(session) {
  const channel = await client.channels.fetch(session.channelId).catch(() => null);
  if (!channel) return;

  while (session.players.size > 1 && !session.finished) {
    const players = [...session.players.values()];
    const imageBuffer = await makeWheelImage(players.length);
    const attachment = new AttachmentBuilder(imageBuffer, { name: "roulette.png" });

    await channel.send({
      embeds: [makeEmbed("🎡 عجلة الروليت", `عدد المتبقين: **${players.length}**\nالعجلة تدور...`, 0x9b59b6)],
      files: [attachment]
    });

    await new Promise(resolve => setTimeout(resolve, 2500));

    const chooser = players[Math.floor(Math.random() * players.length)];
    session.chooserId = chooser.id;
    const choices = [...session.players.values()].filter(p => p.id !== chooser.id);

    const select = new StringSelectMenuBuilder()
      .setCustomId(`roulette_eliminate_${session.channelId}`)
      .setPlaceholder("اختار العضو اللي تبي تطلعه")
      .setMinValues(1)
      .setMaxValues(1)
      .addOptions(choices.map(player => ({ label: player.username.slice(0, 100), value: player.id })));

    const randomButton = new ButtonBuilder()
      .setCustomId(`roulette_random_${session.channelId}`)
      .setLabel("اختيار عشوائي")
      .setStyle(ButtonStyle.Danger);

    const row1 = new ActionRowBuilder().addComponents(select);
    const row2 = new ActionRowBuilder().addComponents(randomButton);

    const promptMessage = await channel.send({
      content: `🎯 الدور على <@${chooser.id}>!\nعندك **15 ثانية** لاختيار لاعب لإخراجه.\nلو ما اخترتش في الوقت، يتم إخراجك أنت.`,
      components: [row1, row2]
    });

    const filter = i =>
      i.message.id === promptMessage.id &&
      (i.customId === `roulette_eliminate_${session.channelId}` || i.customId === `roulette_random_${session.channelId}`);
    const collector = promptMessage.createMessageComponentCollector({ filter, time: 15000 });
    let eliminatedId = null;

    collector.on("collect", async i => {
      if (i.user.id !== chooser.id) {
        await safeReply(i, "❌ مش دورك تختار في الروليت.");
        return;
      }
      if (i.customId.startsWith("roulette_eliminate_")) eliminatedId = i.values[0];
      else eliminatedId = choices[Math.floor(Math.random() * choices.length)].id;
      await i.update({ components: [] }).catch(() => {});
      collector.stop("selected");
    });
    await new Promise(resolve => collector.once("end", resolve));
    if (collector.endReason !== "selected") {
      await promptMessage.edit({ components: [] }).catch(() => {});
    }

    if (session.finished) break;

    if (!eliminatedId) {
      eliminatedId = chooser.id;
      await channel.send(`⏰ <@${chooser.id}> ما اختارش في الوقت المحدد، وتم إخراجه من الروليت!`);
      session.players.delete(eliminatedId);
    } else {
      if (eliminatedId === chooser.id || !session.players.has(eliminatedId)) eliminatedId = chooser.id;
      const removed = session.players.get(eliminatedId);
      session.players.delete(eliminatedId);
      await channel.send(`💥 <@${chooser.id}> اختار إخراج <@${eliminatedId}>!\n👋 خرج ${removed ? removed.username : "اللاعب"} من الروليت.`);
    }

    if (session.players.size > 1) await new Promise(resolve => setTimeout(resolve, 2000));
  }

  if (session.players.size === 1) {
    const winner = [...session.players.values()][0];
    await channel.send({
      embeds: [makeEmbed("🏆 الفائز بالروليت!", `مبروك <@${winner.id}>! 🎉\nأنت آخر لاعب متبقٍ وفزت بالروليت.`, 0xf1c40f)]
    });
  }

  if (session.players.size === 0) await channel.send("❌ انتهت الروليت بدون فائز.");
  session.finished = true;
  rouletteSessions.delete(session.channelId);
}

// =====================================
// نظام السجن وإعداداته لكل سيرفر
// =====================================
async function ensureJailRole(guild) {
  const cfg = getGuildSettings(guild.id).jail;
  let role = cfg.roleId ? await guild.roles.fetch(cfg.roleId).catch(() => null) : null;
  if (!role) {
    role = await guild.roles.create({
      name: "NEXUS | سجين",
      color: 0x555555,
      permissions: [],
      reason: "إنشاء رتبة نظام السجن الخاص ببوت NEXUS"
    });
    cfg.roleId = role.id;
    saveGuildSettings();
  }
  return role;
}

function getJailOverwriteSnapshot(overwrite) {
  if (!overwrite) return null;
  return {
    allow: overwrite.allow.bitfield.toString(),
    deny: overwrite.deny.bitfield.toString()
  };
}

function getJailAffectedChannels(guild, selectedChannel = null) {
  const all = [...guild.channels.cache.values()];
  if (!selectedChannel) return all;
  if (selectedChannel.type === ChannelType.GuildCategory) {
    return all.filter(ch => ch.id === selectedChannel.id || ch.parentId === selectedChannel.id);
  }
  return [selectedChannel];
}

async function applyJailMemberToChannel(guild, member, channel, state) {
  if (!channel?.permissionOverwrites || channel.isThread?.()) return;
  state.channels ||= {};
  if (!Object.prototype.hasOwnProperty.call(state.channels, channel.id)) {
    const previous = channel.permissionOverwrites.cache.get(member.id);
    state.channels[channel.id] = previous ? getJailOverwriteSnapshot(previous) : null;
  }
  const allowed = new Set(getGuildSettings(guild.id).jail.visibleChannelIds || []);
  const visible = allowed.has(channel.id) || (channel.parentId && allowed.has(channel.parentId));
  try {
    await channel.permissionOverwrites.edit(member.id, {
      ViewChannel: Boolean(visible),
      ReadMessageHistory: Boolean(visible)
    }, "تطبيق نظام السجن NEXUS");
  } catch (error) {
    saveGuildSettings();
    throw error;
  }
}

async function syncJailChannelOverwrites(guild, selectedChannel = null, onlyMemberId = null) {
  const cfg = getGuildSettings(guild.id).jail;
  const channels = getJailAffectedChannels(guild, selectedChannel);
  const role = cfg.roleId ? await guild.roles.fetch(cfg.roleId).catch(() => null) : null;
  const visibleIds = new Set(cfg.visibleChannelIds || []);
  const failures = [];

  // Role overwrite is the baseline. Member-specific overwrites below take priority
  // over permissions inherited from any of the member's other roles.
  if (role) {
    for (const ch of channels) {
      if (!ch?.permissionOverwrites || ch.isThread?.()) continue;
      const visible = visibleIds.has(ch.id) || (ch.parentId && visibleIds.has(ch.parentId));
      try {
        await ch.permissionOverwrites.edit(role.id, {
          ViewChannel: Boolean(visible),
          ReadMessageHistory: Boolean(visible)
        }, "تحديث صلاحيات رتبة السجن NEXUS");
      } catch (error) {
        failures.push(`${ch.name || ch.id}: ${error.message}`);
      }
    }
  }

  const jailEntries = Object.entries(cfg.members || {}).filter(([userId]) => !onlyMemberId || userId === onlyMemberId);
  for (const [userId, state] of jailEntries) {
    const member = guild.members.cache.get(userId) || await guild.members.fetch(userId).catch(() => null);
    if (!member) continue;
    for (const ch of channels) {
      if (!ch?.permissionOverwrites || ch.isThread?.()) continue;
      state.channels ||= {};
      if (!Object.prototype.hasOwnProperty.call(state.channels, ch.id)) {
        state.channels[ch.id] = getJailOverwriteSnapshot(ch.permissionOverwrites.cache.get(member.id));
      }
      const visible = visibleIds.has(ch.id) || (ch.parentId && visibleIds.has(ch.parentId));
      try {
        await ch.permissionOverwrites.edit(member.id, {
          ViewChannel: Boolean(visible),
          ReadMessageHistory: Boolean(visible)
        }, "تطبيق نظام السجن NEXUS");
      } catch (error) {
        failures.push(`${ch.name || ch.id} للعضو ${userId}: ${error.message}`);
      }
    }
  }
  saveGuildSettings();
  if (failures.length) throw new Error(failures.slice(0, 6).join(" | "));
}

async function restoreJailMemberOverwrites(guild, member) {
  const cfg = getGuildSettings(guild.id).jail;
  const state = cfg.members?.[member.id];
  const failures = [];
  if (state?.channels) {
    for (const [channelId, snapshot] of Object.entries(state.channels)) {
      const channel = guild.channels.cache.get(channelId) || await guild.channels.fetch(channelId).catch(() => null);
      if (!channel?.permissionOverwrites) continue;
      try {
        if (snapshot === null) {
          if (channel.permissionOverwrites.cache.has(member.id)) {
            await channel.permissionOverwrites.delete(member.id, "إزالة صلاحية السجن الشخصية");
          }
        } else if (snapshot && snapshot.allow !== undefined && snapshot.deny !== undefined) {
          await channel.permissionOverwrites.edit(member.id, {
            allow: BigInt(snapshot.allow),
            deny: BigInt(snapshot.deny)
          }, "استعادة كامل صلاحيات العضو بعد فك السجن");
        } else {
          // Compatibility with snapshots created by earlier NEXUS versions.
          await channel.permissionOverwrites.edit(member.id, snapshot, "استعادة صلاحيات العضو بعد فك السجن");
        }
      } catch (error) {
        failures.push(`${channel.name || channelId}: ${error.message || "تعذر استرجاع الصلاحية"}`);
      }
    }
  }
  if (failures.length) {
    saveGuildSettings();
    throw new Error(failures.slice(0, 6).join(" | "));
  }
  delete cfg.members[member.id];
  saveGuildSettings();
}

async function jailMember(interaction, target) {
  const guild = interaction.guild;
  const me = guild.members.me || await guild.members.fetch(client.user.id).catch(() => null);
  if (!me?.permissions.has(PermissionFlagsBits.ManageRoles) || !me.permissions.has(PermissionFlagsBits.ManageChannels)) {
    return safeReply(interaction, "❌ البوت يحتاج صلاحية Manage Roles وManage Channels لتشغيل نظام السجن.");
  }
  if (target.id === guild.ownerId || target.id === client.user.id || target.user.bot) return safeReply(interaction, "❌ ما نقدرش نسجن مالك السيرفر أو البوتات.");
  if (target.permissions.has(PermissionFlagsBits.Administrator)) return safeReply(interaction, "❌ ما نقدرش نضمن إخفاء الرومات عن عضو عنده Administrator لأنها تتجاوز صلاحيات الرومات.");
  if (target.roles.highest.position >= me.roles.highest.position) return safeReply(interaction, "❌ رتبة العضو أعلى من رتبة البوت أو مساوية لها. ارفع رتبة البوت فوقها.");
  if (interaction.user.id !== guild.ownerId && target.roles.highest.position >= interaction.member.roles.highest.position) return safeReply(interaction, "❌ رتبة العضو أعلى منك أو مساوية لرتبتك.");
  await interaction.deferReply({ ephemeral: true });
  const role = await ensureJailRole(guild);
  const jailCfg = getGuildSettings(guild.id).jail;
  const jailReason = interaction.options?.getString?.("سبب") || "لم يتم تحديد سبب";
  jailCfg.members[target.id] ||= { channels: {}, since: Date.now(), moderatorId: interaction.user.id, reason: jailReason };
  jailCfg.members[target.id].moderatorId = interaction.user.id;
  jailCfg.members[target.id].reason = jailReason;
  if (!target.roles.cache.has(role.id)) await target.roles.add(role, `سجن بواسطة ${interaction.user.tag}`);
  await syncJailChannelOverwrites(guild, null, target.id);
  await sendConfiguredLog(guild.id, "jail", "jail", "🔒 سجن عضو", `**العضو:** <@${target.id}>
**بواسطة:** <@${interaction.user.id}>
**السبب:** ${jailReason}
**رتبة السجن:** <@&${role.id}>`, 0xe67e22);
  return safeReply(interaction, `🔒 تم سجن ${target} بنجاح. العضو لا يستطيع رؤية إلا الرومات التي حددها مالك السيرفر في /اعدادات سجن.`);
}

async function releaseJailedMember(interaction, target) {
  const cfg = getGuildSettings(interaction.guild.id).jail;
  const role = cfg.roleId ? await interaction.guild.roles.fetch(cfg.roleId).catch(() => null) : null;
  const savedJailState = cfg.members?.[target.id];
  const hasSavedJailState = Boolean(savedJailState);
  if ((!role || !target.roles.cache.has(role.id)) && !hasSavedJailState) return safeReply(interaction, "ℹ️ العضو هذا مش مسجون.");
  await interaction.deferReply({ ephemeral: true });
  await restoreJailMemberOverwrites(interaction.guild, target);
  if (role && target.roles.cache.has(role.id)) await target.roles.remove(role, `فك السجن بواسطة ${interaction.user.tag}`);
  await sendConfiguredLog(interaction.guild.id, "jail", "unjail", "🔓 فك سجن عضو", `**العضو:** <@${target.id}>\n**بواسطة:** <@${interaction.user.id}>\n**سبب السجن السابق:** ${savedJailState?.reason || "غير محفوظ"}`, 0x2ecc71);
  return safeReply(interaction, `🔓 تم فك السجن عن ${target} واسترجاع صلاحيات الرومات السابقة.`);
}

// لوق حذف وتعديل الرسائل (يعتمد على Message Content intent وView Audit Log اختيارياً)
client.on("messageDelete", async message => {
  try {
    if (!message.guild || message.author?.bot) return;
    const author = message.author ? `<@${message.author.id}>` : "عضو غير معروف (رسالة جزئية)";
    const content = (message.content || "[محتوى الرسالة غير متاح؛ قد تكون الرسالة غير مخزنة مؤقتاً]").slice(0, 1500);
    const files = message.attachments?.size ? [...message.attachments.values()].map(a => a.url).slice(0, 5).join("\n") : "لا توجد";
    // Discord لا يرسل هوية الحاذف ضمن messageDelete؛ نطابق سجل التدقيق بعد مهلة قصيرة.
    let deleter = "غير متاح من Discord";
    const canReadAudit = Boolean(message.guild.members.me?.permissions.has(PermissionFlagsBits.ViewAuditLog));
    if (canReadAudit && message.author?.id) {
      // إعادة المحاولة تساعد لأن سجل التدقيق قد يتأخر قليلاً عن حدث الرسالة.
      for (let attempt = 0; attempt < 3 && deleter === "غير متاح من Discord"; attempt++) {
        if (attempt) await new Promise(resolve => setTimeout(resolve, 700));
        else await new Promise(resolve => setTimeout(resolve, 1200));
        const audit = await message.guild.fetchAuditLogs({ type: AuditLogEvent.MessageDelete, limit: 10 }).catch(() => null);
        const match = audit?.entries.find(entry =>
          entry.target?.id === message.author.id &&
          entry.extra?.channel?.id === message.channelId &&
          Date.now() - entry.createdTimestamp >= 0 &&
          Date.now() - entry.createdTimestamp < 20000
        );
        if (match?.executor) deleter = `<@${match.executor.id}>`;
      }
    } else if (!canReadAudit) {
      deleter = "البوت يحتاج صلاحية View Audit Log لتحديد الحاذف";
    }
    if (deleter === "غير متاح من Discord" && message.author?.id) {
      deleter = `غير متاح (قد يكون صاحب الرسالة حذفها بنفسه: <@${message.author.id}>)`;
    }
    await sendMessageLog("🗑️ حذف رسالة", `**صاحب الرسالة:** ${author}\n**حذفها:** ${deleter}\n**الروم:** <#${message.channelId}>\n**المحتوى:**\n${content}\n**المرفقات:** ${files}`, 0xe67e22, message.guild.id);
  } catch (error) { console.error("خطأ في لوق حذف الرسالة:", error); }
});

client.on("messageUpdate", async (oldMessage, newMessage) => {
  try {
    if (!newMessage.guild || newMessage.author?.bot) return;
    if (oldMessage.partial) await oldMessage.fetch().catch(() => null);
    const before = oldMessage.content || "[المحتوى السابق غير متاح]";
    const after = newMessage.content || "[المحتوى الجديد فارغ أو غير متاح]";
    if (before === after) return;
    await sendMessageLog("✏️ تعديل رسالة", `**العضو:** ${newMessage.author ? `<@${newMessage.author.id}>` : "غير معروف"}\n**الروم:** <#${newMessage.channelId}>\n**قبل:**\n${before.slice(0, 1200)}\n**بعد:**\n${after.slice(0, 1200)}`, 0x3498db, newMessage.guild.id);
  } catch (error) { console.error("خطأ في لوق تعديل الرسالة:", error); }
});

client.on("messageReactionAdd", async (reaction, user) => {
  try {
    if (user.bot) return;
    if (reaction.partial) await reaction.fetch().catch(() => null);
    const message = reaction.message;
    if (!message?.guild) return;
    const emoji = reaction.emoji.id ? `<:${reaction.emoji.name}:${reaction.emoji.id}>` : reaction.emoji.name || "إيموجي غير معروف";
    const messageFiles = message.attachments?.size ? [...message.attachments.values()].slice(0, 4).map(a => a.url).join("\n") : "لا توجد";
    await sendConfiguredLog(message.guild.id, "other", "reaction_add", "➕ إضافة إيموجي على رسالة", `**العضو الذي أضافه:** <@${user.id}>\n**الإيموجي:** ${emoji}\n**روم الرسالة:** <#${message.channelId}>\n**صاحب الرسالة:** ${message.author ? `<@${message.author.id}>` : "غير معروف"}\n**نص الرسالة:**\n${(message.content || "الرسالة لا تحتوي نصاً أو أن محتواها غير متاح").slice(0, 1400)}\n**مرفقات الرسالة:** ${messageFiles}\n**رابط الرسالة:** ${message.url || `https://discord.com/channels/${message.guild.id}/${message.channelId}/${message.id}`}`, 0x1abc9c);
  } catch (error) { console.error("خطأ في لوق التفاعلات:", error); }
});

// =====================================
// لوحة إعدادات التكتات
// =====================================
async function saveTicketPanelImage(guild, attachment) {
  const allowedTypes = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "image/gif": "gif"
  };
  const extension = allowedTypes[attachment.contentType];
  if (!extension) throw new Error("الصورة لازم تكون PNG أو JPG أو WEBP أو GIF.");
  if (attachment.size > 8 * 1024 * 1024) throw new Error("حجم الصورة أكبر من 8 ميجابايت.");

  const response = await fetch(attachment.url);
  if (!response.ok) throw new Error("ما قدرتش ننزّل الصورة المرفوعة. جرّب ترفعها مرة ثانية.");
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length || buffer.length > 8 * 1024 * 1024) throw new Error("حجم الصورة غير صالح أو أكبر من 8 ميجابايت.");

  const filePath = `./ticket-panel-${guild.id}.${extension}`;
  const cfg = getGuildSettings(guild.id).ticket;
  const previousPath = cfg.panelImagePath;
  const tempPath = `${filePath}.tmp`;
  fs.writeFileSync(tempPath, buffer);
  fs.renameSync(tempPath, filePath);
  cfg.panelImagePath = filePath;
  if (previousPath && previousPath !== filePath && previousPath.startsWith(`./ticket-panel-${guild.id}.`) && fs.existsSync(previousPath)) {
    try { fs.unlinkSync(previousPath); } catch (error) { console.error("تعذر حذف صورة التكت القديمة:", error); }
  }
  saveGuildSettings();
}

function ticketSettingsPanelRows() {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("ticket_settings:description").setLabel("وصف اللوحة").setEmoji("📝").setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId("ticket_settings:open_buttons").setLabel("أزرار فتح التكت").setEmoji("🎟️").setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId("ticket_settings:panel_channel").setLabel("روم اللوحة").setEmoji("📢").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("ticket_settings:create_category").setLabel("إضافة كتالوج التكتات").setEmoji("📁").setStyle(ButtonStyle.Success)
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("ticket_settings:control_a").setLabel("أزرار التحكم 1").setEmoji("⚙️").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("ticket_settings:control_b").setLabel("أزرار التحكم 2").setEmoji("🛠️").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("ticket_settings:messages").setLabel("رسائل التكت").setEmoji("💬").setStyle(ButtonStyle.Success)
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("ticket_settings:staff_role").setLabel("رتبة فريق التكتات").setEmoji("👮").setStyle(ButtonStyle.Secondary)
    )
  ];
}

function ticketSettingsModal(interaction, kind) {
  const cfg = getGuildSettings(interaction.guild.id).ticket;
  const modal = new ModalBuilder();
  const add = (id, label, value, style = TextInputStyle.Short, max = 100) => {
    const input = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style)
      .setRequired(false).setMaxLength(max).setValue(String(value || "").slice(0, max));
    return new ActionRowBuilder().addComponents(input);
  };
  const definitions = {
    description: ["وصف لوحة التكتات", [add("value", "الوصف الجديد", cfg.panelDescription, TextInputStyle.Paragraph, 4000)]],
    open_buttons: ["تعديل أزرار فتح التكت", [
      add("buy_label", "اسم زر الشراء", cfg.buyLabel), add("buy_emoji", "إيموجي زر الشراء", cfg.buyEmoji, TextInputStyle.Short, 20),
      add("support_label", "اسم زر الدعم الفني", cfg.supportLabel), add("support_emoji", "إيموجي زر الدعم", cfg.supportEmoji, TextInputStyle.Short, 20)
    ]],
    panel_channel: ["تحديد روم لوحة التكتات", [add("value", "آيدي الروم أو منشن الروم", cfg.panelChannelId || interaction.guild.systemChannelId || "ضع آيدي روم كتابي", TextInputStyle.Short, 30)]],
    staff_role: ["رتبة فريق التكتات", [add("value", "آيدي الرتبة (اختياري)", cfg.staffRoleId || (interaction.guild.roles.cache.has(TICKET_STAFF_ROLE_ID) ? TICKET_STAFF_ROLE_ID : ""), TextInputStyle.Short, 30)]],
    control_a: ["أزرار التحكم: الاستلام والإغلاق", [
      add("claim_label", "اسم زر الاستلام", cfg.claimLabel), add("claim_emoji", "إيموجي زر الاستلام", cfg.claimEmoji, TextInputStyle.Short, 20),
      add("close_label", "اسم زر القفل", cfg.closeLabel), add("close_emoji", "إيموجي زر الإغلاق", cfg.closeEmoji, TextInputStyle.Short, 20)
    ]],
    control_b: ["أزرار التحكم: الإضافة والاستدعاء", [
      add("add_label", "اسم زر إضافة شخص", cfg.addLabel), add("add_emoji", "إيموجي زر الإضافة", cfg.addEmoji, TextInputStyle.Short, 20),
      add("call_label", "اسم زر الاستدعاء", cfg.callLabel), add("call_emoji", "إيموجي زر الاستدعاء", cfg.callEmoji, TextInputStyle.Short, 20)
    ]],
    messages: ["رسائل الترحيب داخل التكت", [
      add("buy_message", "رسالة تكت الشراء", cfg.buyMessage, TextInputStyle.Paragraph, 4000),
      add("support_message", "رسالة تكت الدعم الفني", cfg.supportMessage, TextInputStyle.Paragraph, 4000)
    ]]
  };
  const definition = definitions[kind];
  if (!definition) return null;
  modal.setCustomId(`ticket_settings_modal:${kind}`).setTitle(definition[0]);
  modal.addComponents(...definition[1]);
  return modal;
}

async function handleTicketSettingsModal(interaction) {
  if (!canManageTicketSettings(interaction.member)) {
    return safeReply(interaction, "❌ إعدادات التكتات للإدارة فقط.");
  }
  // نعطي Discord تأكيداً فورياً حتى لا تنتهي مهلة التفاعل أثناء تحديث اللوحة.
  if (!interaction.deferred && !interaction.replied) {
    await interaction.deferReply({ ephemeral: true });
  }
  const cfg = getGuildSettings(interaction.guild.id).ticket;
  const kind = interaction.customId.split(":")[1];
  const get = id => interaction.fields.getTextInputValue(id).trim();
  const keep = (key, id) => { const value = get(id); if (value) cfg[key] = value; };

  if (kind === "description") {
    const value = get("value"); if (!value) return safeReply(interaction, "❌ الوصف ما ينفعش يكون فارغ.");
    cfg.panelDescription = value;
  } else if (kind === "panel_channel") {
    // يقبل آيدي الروم أو منشنه أو رابط Discord، مع رفض أي نص غير آيدي رقمي.
    const raw = get("value");
    const match = raw.match(/(?:channels\/\d+\/)?(\d{17,20})/) || raw.match(/^<#(\d+)>$/);
    const id = match?.[1] || "";
    if (!id) return safeReply(interaction, "❌ آيدي الروم غير صحيح. انسخ آيدي روم كتابي أو منشن الروم بالشكل #الروم.");
    const channel = await interaction.guild.channels.fetch(id).catch(() => null);
    const validTextChannel = channel &&
      [ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(channel.type) &&
      channel.guildId === interaction.guild.id;
    if (!validTextChannel) return safeReply(interaction, "❌ الروم غير صحيح. لازم تختار روم كتابي أو روم إعلانات من نفس السيرفر.");
    const botMember = interaction.guild.members.me || await interaction.guild.members.fetch(client.user.id).catch(() => null);
    const permissions = botMember ? channel.permissionsFor(botMember) : null;
    if (!permissions?.has(PermissionFlagsBits.ViewChannel) ||
        !permissions?.has(PermissionFlagsBits.SendMessages) ||
        !permissions?.has(PermissionFlagsBits.EmbedLinks)) {
      return safeReply(interaction, "❌ البوت ما عندهش صلاحيات في الروم هذا. فعّل له View Channel وSend Messages وEmbed Links ثم جرّب.");
    }
    cfg.panelChannelId = channel.id;
  } else if (kind === "staff_role") {
    const raw = get("value").replace(/[<@&>]/g, "");
    if (!raw) cfg.staffRoleId = null;
    else {
      const role = await interaction.guild.roles.fetch(raw).catch(() => null);
      if (!role || role.id === interaction.guild.id || role.managed) return safeReply(interaction, "❌ الرتبة غير صحيحة أو رتبة مُدارة.");
      cfg.staffRoleId = role.id;
    }
  } else if (kind === "open_buttons") {
    keep("buyLabel", "buy_label"); keep("buyEmoji", "buy_emoji");
    keep("supportLabel", "support_label"); keep("supportEmoji", "support_emoji");
  } else if (kind === "control_a") {
    keep("claimLabel", "claim_label"); keep("claimEmoji", "claim_emoji");
    keep("closeLabel", "close_label"); keep("closeEmoji", "close_emoji");
  } else if (kind === "control_b") {
    keep("addLabel", "add_label"); keep("addEmoji", "add_emoji");
    keep("callLabel", "call_label"); keep("callEmoji", "call_emoji");
  } else if (kind === "messages") {
    keep("buyMessage", "buy_message"); keep("supportMessage", "support_message");
  } else {
    return safeReply(interaction, "❌ نوع الإعداد غير معروف.");
  }
  try { saveGuildSettings(); } catch (error) { console.error("تعذر حفظ إعدادات التكت:", error); return safeReply(interaction, "❌ ما قدرتش نحفظ الإعدادات في الملف."); }
  const panelUpdated = await sendTicketPanel(interaction.guild);
  return safeReply(interaction, panelUpdated
    ? "✅ تم حفظ الإعدادات وتحديث لوحة التكتات في الروم المحدد."
    : "✅ تم حفظ الإعدادات، لكن ما قدرتش نحدّث اللوحة تلقائياً. تأكد من روم اللوحة وصلاحيات البوت.");
}

// =====================================
// التعامل مع الأزرار وأوامر السلاش
// =====================================

client.on("interactionCreate", async interaction => {
  try {
    if (interaction.isStringSelectMenu() && interaction.customId === "logs_category") {
      if (!canManageBotSettings(interaction.member)) return safeReply(interaction, "❌ لوحة اللوقات متاحة للإدارة فقط.");
      return interaction.update(buildLogsPanel(interaction.guild, interaction.values[0]));
    }
    if (interaction.isStringSelectMenu() && interaction.customId.startsWith("logs_events:")) {
      if (!canManageBotSettings(interaction.member)) return safeReply(interaction, "❌ لوحة اللوقات متاحة للإدارة فقط.");
      const category = interaction.customId.split(":")[1];
      if (!LOG_CATEGORIES[category]) return safeReply(interaction, "❌ القسم غير معروف.");
      const cfg = getGuildSettings(interaction.guild.id).logs.categories;
      cfg[category] ||= { channelId: null, enabledEvents: [] };
      cfg[category].enabledEvents = interaction.values;
      saveGuildSettings();
      return interaction.update(buildLogsPanel(interaction.guild, category));
    }
    if (interaction.isChannelSelectMenu() && interaction.customId.startsWith("logs_channel:")) {
      if (!canManageBotSettings(interaction.member)) return safeReply(interaction, "❌ لوحة اللوقات متاحة للإدارة فقط.");
      const category = interaction.customId.split(":")[1];
      if (!LOG_CATEGORIES[category]) return safeReply(interaction, "❌ القسم غير معروف.");
      const cfg = getGuildSettings(interaction.guild.id).logs.categories;
      cfg[category] ||= { channelId: null, enabledEvents: [] };
      cfg[category].channelId = interaction.values[0];
      saveGuildSettings();
      return interaction.update(buildLogsPanel(interaction.guild, category));
    }
    if (interaction.isChannelSelectMenu() && interaction.customId === "rating_channel_select") {
      if (!canManageBotSettings(interaction.member)) return safeReply(interaction, "❌ إعدادات التقييم للإدارة فقط.");
      const channel = await interaction.guild.channels.fetch(interaction.values[0]).catch(() => null);
      if (!channel || ![ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(channel.type)) return safeReply(interaction, "❌ اختار روم كتابي أو روم إعلانات صحيح.");
      const botMember = interaction.guild.members.me || await interaction.guild.members.fetch(client.user.id).catch(() => null);
      const perms = botMember ? channel.permissionsFor(botMember) : null;
      if (!perms?.has(PermissionFlagsBits.ViewChannel) || !perms?.has(PermissionFlagsBits.SendMessages) || !perms?.has(PermissionFlagsBits.EmbedLinks)) return safeReply(interaction, "❌ البوت يحتاج View Channel وSend Messages وEmbed Links في الروم المختار.");
      getGuildSettings(interaction.guild.id).rating.channelId = channel.id;
      saveGuildSettings();
      return interaction.update(buildRatingSettingsPanel(interaction.guild));
    }
    if (interaction.isButton() && interaction.customId === "rating_shortcut_edit") {
      if (!canManageBotSettings(interaction.member)) return safeReply(interaction, "❌ إعدادات التقييم للإدارة فقط.");
      return interaction.showModal(buildRatingShortcutModal(interaction.guild));
    }
    if (interaction.isModalSubmit() && interaction.customId === "rating_shortcut_modal") {
      if (!canManageBotSettings(interaction.member)) return safeReply(interaction, "❌ إعدادات التقييم للإدارة فقط.");
      const shortcut = interaction.fields.getTextInputValue("rating_shortcut_value").trim();
      if (!shortcut || shortcut.length > 32 || /\s/.test(shortcut)) return safeReply(interaction, "❌ الاختصار لازم يكون كلمة أو رمز بدون مسافات، مثل +");
      getGuildSettings(interaction.guild.id).rating.shortcut = shortcut;
      saveGuildSettings();
      return safeReply(interaction, `✅ تم تحديث اختصار التقييم إلى: ${shortcut}`);
    }
    if (interaction.isButton() && interaction.customId === "rating_submit") {
      if (!canUseRating(interaction.member, interaction.guild.id)) return safeReply(interaction, "❌ ما عندكش صلاحية تقييم الإداريين. لازم الإدارة تسمح لك من /سماح ثم صلاحيات وتختار الأمر: تقييم.");
      return interaction.showModal(buildRatingModal());
    }
    if (interaction.isButton() && interaction.customId === "rating_publish") {
      if (!canManageBotSettings(interaction.member)) return safeReply(interaction, "❌ نشر لوحة التقييم للإدارة فقط.");
      const result = await publishRatingPanel(interaction.guild);
      return safeReply(interaction, result.message);
    }
    if (interaction.isModalSubmit() && interaction.customId === "rating_submit_modal") {
      if (!canUseRating(interaction.member, interaction.guild.id)) return safeReply(interaction, "❌ ما عندكش صلاحية تقييم الإداريين. لازم الإدارة تسمح لك من /سماح ثم صلاحيات وتختار الأمر: تقييم.");
      const rawAdmin = interaction.fields.getTextInputValue("rating_admin").trim();
      const adminId = rawAdmin.match(/\d{17,20}/)?.[0];
      const starsRaw = interaction.fields.getTextInputValue("rating_stars").trim();
      const stars = Number(starsRaw);
      const comment = interaction.fields.getTextInputValue("rating_comment")?.trim() || "";
      if (!adminId) return safeReply(interaction, "❌ اكتب منشن إداري صحيح أو آيدي حسابه.");
      if (!Number.isInteger(stars) || stars < 1 || stars > 5) return safeReply(interaction, "❌ التقييم لازم يكون رقم صحيح من 1 إلى 5.");
      const adminMember = await interaction.guild.members.fetch(adminId).catch(() => null);
      if (!adminMember) return safeReply(interaction, "❌ الإداري مش موجود في السيرفر.");
      const staffRoleId = getGuildSettings(interaction.guild.id).ticket.staffRoleId || TICKET_STAFF_ROLE_ID;
      const isStaff = adminMember.roles.cache.has(staffRoleId) || adminMember.roles.cache.has(ADMIN_ROLE_ID) || adminMember.permissions.has(PermissionFlagsBits.Administrator);
      if (!isStaff) return safeReply(interaction, "❌ تقدر تقيّم أفراد الإدارة وفريق الدعم فقط.");
      if (adminId === interaction.user.id) return safeReply(interaction, "❌ ما تقدرش تقيّم نفسك.");
      const ratingCfg = getGuildSettings(interaction.guild.id).rating;
      if (!ratingCfg.channelId) return safeReply(interaction, "❌ الإدارة لم تحدد روم التقييم بعد. يرجى إبلاغ الإدارة بإعداد /اعدادات تقييم.");
      const ratingDestination = await interaction.guild.channels.fetch(ratingCfg.channelId).catch(() => null);
      if (!ratingDestination?.isTextBased()) return safeReply(interaction, "❌ روم التقييم المحدد غير موجود. يرجى إبلاغ الإدارة لتحديث إعدادات التقييم.");
      const existing = ratingCfg.reviews.find(item => item.reviewerId === interaction.user.id && item.adminId === adminId);
      const review = { reviewerId: interaction.user.id, adminId, stars, comment, updatedAt: Date.now() };
      if (existing) Object.assign(existing, review);
      else ratingCfg.reviews.push({ ...review, createdAt: Date.now() });
      saveGuildSettings();
      const count = ratingCfg.reviews.filter(item => item.adminId === adminId).length;
      const total = ratingCfg.reviews.filter(item => item.adminId === adminId).reduce((sum, item) => sum + (Number(item.stars) || 0), 0);
      const ratingEmbed = new EmbedBuilder()
        .setColor(0xf1c40f)
        .setTitle("⭐ تقييم إداري جديد")
        .addFields(
          { name: "👮 الإداري", value: `<@${adminId}>`, inline: false },
          { name: "⭐ التقييم", value: `${"⭐".repeat(stars)} (${stars}/5)`, inline: false },
          { name: "💬 التعليق", value: comment || "بدون تعليق", inline: false },
          { name: "👤 العضو الذي قيّم", value: `<@${interaction.user.id}>`, inline: false },
          { name: "📊 متوسط تقييم الإداري", value: `${(total / count).toFixed(1)}/5`, inline: true },
          { name: "🧮 عدد التقييمات", value: String(count), inline: true }
        )
        .setTimestamp();
      const ratingText = `الإداري: ${adminMember.user.tag} | التقييم: ${stars}/5 | التعليق: ${comment || "بدون تعليق"} | العضو الذي قيّم: ${interaction.user.tag}`;
      const ratingChannel = ratingDestination;
      if (ratingChannel?.isTextBased()) {
        await ratingChannel.send({
          embeds: [ratingEmbed],
          allowedMentions: { users: [adminId, interaction.user.id] }
        }).catch(error => console.error("تعذر نشر التقييم في روم التقييم:", error));
      }
      await sendConfiguredLog(interaction.guild.id, "other", "rating", "⭐ تقييم إداري جديد", ratingText, 0xf1c40f);
      return safeReply(interaction, `✅ تم حفظ تقييمك للإداري <@${adminId}> ونشره في روم التقييم.`);
    }

    if (interaction.isButton() && interaction.customId.startsWith("ticket_settings:")) {
      if (!canManageTicketSettings(interaction.member)) return safeReply(interaction, "❌ إعدادات التكتات للإدارة فقط.");
      const kind = interaction.customId.split(":")[1];
      if (kind === "create_category") {
        await interaction.deferReply({ ephemeral: true });
        const category = await ensureTicketCategory(interaction.guild);
        if (!category) return interaction.editReply("❌ ما قدرتش ننشئ كتالوج التكتات. تأكد أن البوت عنده Manage Channels.");
        return interaction.editReply(`✅ تم تجهيز كتالوج التكتات: **${category.name}**\nأي تكت جديد بيتفتح داخله.`);
      }
      const modal = ticketSettingsModal(interaction, kind);
      if (!modal) return safeReply(interaction, "❌ خيار الإعداد غير معروف.");
      return interaction.showModal(modal);
    }
    if (interaction.isModalSubmit() && interaction.customId.startsWith("ticket_settings_modal:")) return handleTicketSettingsModal(interaction);
    if (interaction.isButton() && interaction.customId.startsWith("tv_")) return handleTempVoiceButton(interaction);
    if (interaction.isModalSubmit() && interaction.customId.startsWith("tv_modal:")) return handleTempVoiceModal(interaction);
    if (interaction.isButton() && interaction.customId === "ticket_open_buy") return openTicket(interaction, "buy");
    if (interaction.isButton() && interaction.customId === "ticket_open_support") return openTicket(interaction, "support");

    if (interaction.isButton() && ["ticket_claim", "ticket_close", "ticket_add", "ticket_call"].includes(interaction.customId)) {
      return handleTicketButton(interaction);
    }

    if (interaction.isModalSubmit() && interaction.customId === "ticket_add_modal") return handleTicketModal(interaction);

    if (interaction.isButton() && interaction.customId.startsWith("color_role_")) {
      const index = Number(interaction.customId.replace("color_role_", ""));
      const roles = getGuildColorRoles(interaction.guild);
      const selected = roles[index];
      if (!selected) return safeReply(interaction, "❌ اللون غير موجود أو تم تغيير إعدادات لوحة الألوان.");

      const member = interaction.member;
      for (const color of roles) {
        if (member.roles.cache.has(color.id)) await member.roles.remove(color.id).catch(() => {});
      }
      await member.roles.add(selected.id);
      return safeReply(interaction, `✅ تم اختيار لون ${selected.name}.`);
    }

    if (interaction.isButton() && interaction.customId.startsWith("roulette_join_")) {
      const channelId = interaction.customId.replace("roulette_join_", "");
      const session = rouletteSessions.get(channelId);
      if (!session || session.started || session.finished) return safeReply(interaction, "❌ انتهى التسجيل في الروليت.");
      if (session.players.has(interaction.user.id)) return safeReply(interaction, "⚠️ أنت مشارك بالفعل.");
      if (session.players.size >= 25) return safeReply(interaction, "❌ الروليت وصلت للحد الأقصى: 25 لاعب.");

      session.players.set(interaction.user.id, { id: interaction.user.id, username: interaction.user.username });
      return safeReply(interaction, "✅ تم تسجيلك في الروليت!");
    }

    if (interaction.isAutocomplete() && interaction.commandName === "اختصارات") {
      const focused = interaction.options.getFocused(true);
      if (focused.name === "الأمر") {
        const query = String(focused.value || "").toLocaleLowerCase();
        const choices = SHORTCUT_TARGETS.filter(name => name.toLocaleLowerCase().includes(query)).slice(0, 25)
          .map(name => ({ name, value: name }));
        return interaction.respond(choices);
      }
      return interaction.respond([]);
    }

    if (!interaction.isChatInputCommand()) return;
    const { commandName, member, guild, channel } = interaction;

    if (commandName === "تقييم") {
      if (!canManageBotSettings(member)) return safeReply(interaction, "❌ نشر لوحة التقييم للإدارة فقط.");
      const result = await publishRatingPanel(guild);
      return safeReply(interaction, result.message);
    }

    if (commandName === "لوقات") {
      if (!canManageBotSettings(member)) return safeReply(interaction, "❌ لوحة اللوقات متاحة للإدارة فقط.");
      return interaction.reply({ ...buildLogsPanel(guild, "procedures"), ephemeral: true });
    }

    if (commandName === "رصيدي") {
      if (!checkConfiguredCommandPermission(guild.id, commandName, member) && !canManageBotSettings(member)) return safeReply(interaction, "❌ ما عندكش صلاحية استعمال الأمر هذا في السيرفر.");
      const balance = getWalletBalance(guild.id, interaction.user.id);
      const embed = new EmbedBuilder()
        .setColor(0x2ecc71)
        .setTitle("💳 محفظتك")
        .setThumbnail(interaction.user.displayAvatarURL())
        .addFields(
          { name: "👤 العضو", value: `<@${interaction.user.id}>`, inline: true },
          { name: "💰 الرصيد", value: `**${formatWalletAmount(balance)}**`, inline: true }
        )
        .setFooter({ text: `محفظة ${guild.name}` })
        .setTimestamp();
      return interaction.reply({ embeds: [embed], ephemeral: false });
    }

    if (commandName === "تحويل") {
      if (!checkConfiguredCommandPermission(guild.id, commandName, member) && !canManageBotSettings(member)) return safeReply(interaction, "❌ ما عندكش صلاحية استعمال الأمر هذا في السيرفر.");
      const recipient = interaction.options.getUser("العضو", true);
      const amount = parseWalletAmount(interaction.options.getNumber("المبلغ", true));
      if (!amount) return safeReply(interaction, "❌ اكتب مبلغاً صحيحاً أكبر من صفر.");
      if (recipient.bot) return safeReply(interaction, "❌ ما تقدرش تحوّل رصيد لحساب بوت.");
      if (recipient.id === interaction.user.id) return safeReply(interaction, "❌ ما تقدرش تحوّل رصيد لنفسك.");
      const recipientMember = await guild.members.fetch(recipient.id).catch(() => null);
      if (!recipientMember) return safeReply(interaction, "❌ العضو المستلم مش موجود في هذا السيرفر.");
      const senderBalance = getWalletBalance(guild.id, interaction.user.id);
      if (senderBalance < amount) return safeReply(interaction, `❌ رصيدك غير كافٍ. رصيدك الحالي: **${formatWalletAmount(senderBalance)}**.`);
      const recipientBalance = getWalletBalance(guild.id, recipient.id);
      const recipientNewBalance = recipientBalance + amount;
      if (!Number.isSafeInteger(recipientNewBalance)) return safeReply(interaction, "❌ رصيد المستلم النهائي كبير جداً.");
      const wallet = getGuildSettings(guild.id).wallet;
      wallet.balances[interaction.user.id] = senderBalance - amount;
      wallet.balances[recipient.id] = recipientNewBalance;
      saveGuildSettings();
      const embed = new EmbedBuilder()
        .setColor(0x3498db)
        .setTitle("💸 تم تحويل الرصيد")
        .addFields(
          { name: "من", value: `<@${interaction.user.id}>`, inline: true },
          { name: "إلى", value: `<@${recipient.id}>`, inline: true },
          { name: "المبلغ", value: `**${formatWalletAmount(amount)}**`, inline: false },
          { name: "رصيدك المتبقي", value: `**${formatWalletAmount(senderBalance - amount)}**`, inline: false }
        )
        .setTimestamp();
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (commandName === "إضافة_رصيد") {
      if (!canUseRestrictedCommand(member, guild.id, "إضافة_رصيد")) {
        return safeReply(interaction, "❌ ما عندكش صلاحية إضافة الرصيد. الإدارة تقدر تسمح لك من /اعدادات ثم صلاحيات وتختار الأمر: إضافة_رصيد.");
      }
      const recipient = interaction.options.getUser("العضو", true);
      const amount = parseWalletAmount(interaction.options.getNumber("المبلغ", true));
      if (!amount) return safeReply(interaction, "❌ اكتب مبلغاً صحيحاً أكبر من صفر.");
      if (recipient.bot) return safeReply(interaction, "❌ ما تقدرش تضيف رصيد لحساب بوت.");
      const recipientMember = await guild.members.fetch(recipient.id).catch(() => null);
      if (!recipientMember) return safeReply(interaction, "❌ العضو مش موجود في هذا السيرفر.");
      const updatedBalance = getWalletBalance(guild.id, recipient.id) + amount;
      if (!Number.isSafeInteger(updatedBalance)) return safeReply(interaction, "❌ الرصيد النهائي كبير جداً.");
      setWalletBalance(guild.id, recipient.id, updatedBalance);
      const embed = new EmbedBuilder()
        .setColor(0x2ecc71)
        .setTitle("➕ تمت إضافة رصيد")
        .addFields(
          { name: "👤 العضو", value: `<@${recipient.id}>`, inline: true },
          { name: "💵 المبلغ المضاف", value: `**${formatWalletAmount(amount)}**`, inline: true },
          { name: "💰 الرصيد الجديد", value: `**${formatWalletAmount(updatedBalance)}**`, inline: false },
          { name: "بواسطة", value: `<@${interaction.user.id}>`, inline: true }
        )
        .setTimestamp();
      return interaction.reply({ embeds: [embed], ephemeral: false });
    }

    
    if (commandName === "خصم") {
      if (!canUseRestrictedCommand(member, guild.id, "خصم")) {
        return safeReply(interaction, "❌ ما عندكش صلاحية خصم الرصيد. الإدارة تقدر تسمح لك من /اعدادات ثم صلاحيات وتختار الأمر: خصم.");
      }
      const recipient = interaction.options.getUser("العضو", true);
      const amount = parseWalletAmount(interaction.options.getNumber("المبلغ", true));
      if (!amount) return safeReply(interaction, "❌ اكتب مبلغاً صحيحاً أكبر من صفر.");
      if (recipient.bot) return safeReply(interaction, "❌ ما تقدرش تخصم رصيد من حساب بوت.");
      const recipientMember = await guild.members.fetch(recipient.id).catch(() => null);
      if (!recipientMember) return safeReply(interaction, "❌ العضو مش موجود في هذا السيرفر.");
      const currentBalance = getWalletBalance(guild.id, recipient.id);
      if (currentBalance < amount) return safeReply(interaction, `❌ رصيد العضو غير كافٍ. رصيده الحالي: ${formatWalletAmount(currentBalance)}.`);
      const updatedBalance = currentBalance - amount;
      setWalletBalance(guild.id, recipient.id, updatedBalance);
      const embed = new EmbedBuilder()
        .setColor(0xe67e22)
        .setTitle("➖ تم خصم رصيد")
        .addFields(
          { name: "👤 العضو", value: `<@${recipient.id}>`, inline: true },
          { name: "💵 المبلغ المخصوم", value: `**${formatWalletAmount(amount)}**`, inline: true },
          { name: "💰 الرصيد الجديد", value: `**${formatWalletAmount(updatedBalance)}**`, inline: false },
          { name: "بواسطة", value: `<@${interaction.user.id}>`, inline: true }
        )
        .setTimestamp();
      return interaction.reply({ embeds: [embed], ephemeral: false });
    }

if (commandName === "إضافة_إيموجي" || commandName === "إضافة_إيموجيات") {
      if (!checkConfiguredCommandPermission(guild.id, commandName, member) && !canManageBotSettings(member)) return safeReply(interaction, "❌ ما عندكش صلاحية استعمال الأمر هذا في السيرفر.");
      if (!member.permissions?.has(PermissionFlagsBits.ManageGuildExpressions) && !member.permissions?.has(PermissionFlagsBits.Administrator)) {
        return safeReply(interaction, "❌ لازم تكون عندك صلاحية إدارة تعبيرات السيرفر لإضافة الإيموجيات.");
      }
      const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
      if (!me?.permissions?.has(PermissionFlagsBits.ManageGuildExpressions)) {
        return safeReply(interaction, "❌ البوت يحتاج صلاحية إدارة تعبيرات السيرفر.");
      }
      const raw = interaction.options.getString(commandName === "إضافة_إيموجي" ? "الإيموجي" : "الإيموجيات", true);
      const items = commandName === "إضافة_إيموجي"
        ? [raw.trim()]
        : (raw.match(/<a?:[A-Za-z0-9_]{2,32}:\d{17,20}>|\d{17,20}|[^\s,;]+/g) || []);
      if (!items.length) return safeReply(interaction, "❌ اكتب اسم أو آيدي أو منشن إيموجي واحد على الأقل.");
      if (items.length > 12) return safeReply(interaction, "❌ تقدر تضيف 12 إيموجي كحد أقصى في المرة الواحدة.");
      await interaction.deferReply({ ephemeral: true });
      const results = [];
      for (const item of items) results.push(await addEmojiToGuild(guild, item));
      const added = results.filter(item => item.ok);
      const failed = results.filter(item => !item.ok);
      const lines = [
        `✅ **تمت إضافة ${added.length} من ${items.length} إيموجي.**`,
        ...added.map(item => `• ${item.label}`),
        ...(failed.length ? ["", "⚠️ **لم تتم إضافة:**", ...failed.map(item => `• ${item.label}: ${item.error}`)] : [])
      ];
      return interaction.editReply(lines.join("\\n").slice(0, 1900));
    }

    if (commandName === "اعدادات") {
      if ((!canManageBotSettings(member) && !hasExplicitCommandAllow(guild.id, commandName, member)) || (!checkConfiguredCommandPermission(guild.id, commandName, member) && !canManageBotSettings(member))) return safeReply(interaction, "❌ إعدادات NEXUS متاحة للإدارة أو لمن تم السماح له.");
      const cfg = getGuildSettings(guild.id);
      const action = interaction.options.getSubcommand();
      if (action === "تقييم") {
        return interaction.reply({ ...buildRatingSettingsPanel(guild), ephemeral: true });
      }
      if (action === "تكت") {
        if (!canManageTicketSettings(member)) return safeReply(interaction, "❌ إعدادات التكتات للإدارة فقط.");
        const uploadedImage = interaction.options.getAttachment("صورة");
        if (uploadedImage) {
          await interaction.deferReply({ ephemeral: true });
          try {
            await saveTicketPanelImage(guild, uploadedImage);
            const updated = await sendTicketPanel(guild);
            return interaction.editReply({
              content: updated
                ? "✅ تم حفظ الصورة وتحديث لوحة التكتات. تقدر تكمل تعديل باقي الإعدادات من اللوحة هذي."
                : "✅ تم حفظ الصورة، لكن ما قدرتش نحدّث لوحة التكتات تلقائياً. تأكد من روم اللوحة وصلاحيات البوت. تقدر تكمل تعديل الإعدادات من هنا.",
              components: ticketSettingsPanelRows()
            });
          } catch (error) {
            console.error("خطأ في رفع صورة لوحة التكتات:", error);
            return interaction.editReply({ content: `❌ ${error.message || "فشل حفظ الصورة."}`, components: ticketSettingsPanelRows() });
          }
        }
        const tc = getGuildSettings(guild.id).ticket;
        const panelChannel = tc.panelChannelId ? `<#${tc.panelChannelId}>` : "غير محدد — اختار روم اللوحة أولاً";
        const settingsSummary = `**إعدادات هذا السيرفر:**\n• الوصف: ${(tc.panelDescription || "الوصف الافتراضي").slice(0, 180)}\n• زر الشراء: ${tc.buyEmoji} ${tc.buyLabel}\n• زر الدعم: ${tc.supportEmoji} ${tc.supportLabel}\n• روم اللوحة: ${panelChannel}\n• كتالوج التكتات: ${tc.categoryId ? `<#${tc.categoryId}>` : "سيتم إنشاؤه من الزر"}\n• رتبة فريق التكتات: ${tc.staffRoleId ? `<@&${tc.staffRoleId}>` : "غير محددة"}\n• زر الاستلام: ${tc.claimEmoji} ${tc.claimLabel}\n• زر الإغلاق: ${tc.closeEmoji} ${tc.closeLabel}\n• زر الإضافة: ${tc.addEmoji} ${tc.addLabel}\n• زر الاستدعاء: ${tc.callEmoji} ${tc.callLabel}\n• رسالة الشراء: ${(tc.buyMessage || "").slice(0, 90)}\n• رسالة الدعم: ${(tc.supportMessage || "").slice(0, 90)}\n• صورة اللوحة: ${tc.panelImagePath ? "مضافة" : "لا توجد صورة مخصصة"}`;
        return interaction.reply({ content: `🎫 **لوحة إعدادات التكتات**\nاختار القسم اللي تبي تعدله. كل سيرفر عنده إعداداته المستقلة، والخانات تتعبّى بالقيم الافتراضية بدل ما تكون فاضية.\n\n${settingsSummary}\n\n💡 لتغيير صورة اللوحة، استعمل أمر /اعدادات تكت وارفع الصورة في خيار **صورة**.`, components: ticketSettingsPanelRows(), ephemeral: true });
      }
      if (action === "سجن") {
        if (!canManageTicketSettings(member)) return safeReply(interaction, "❌ إعدادات السجن لمالك السيرفر أو الإدارة بصلاحية Manage Server.");
        const botMember = guild.members.me || await guild.members.fetch(client.user.id).catch(() => null);
        if (!botMember?.permissions.has(PermissionFlagsBits.ManageRoles) || !botMember.permissions.has(PermissionFlagsBits.ManageChannels)) {
          return safeReply(interaction, "❌ البوت يحتاج Manage Roles وManage Channels لإعداد نظام السجن.");
        }
        const mode = interaction.options.getString("الإجراء", true);
        const selectedChannel = interaction.options.getChannel("الروم");
        const jailCfg = cfg.jail;
        if ((mode === "add" || mode === "remove") && !selectedChannel) {
          return safeReply(interaction, "❌ اختار الروم في خانة **الروم** قبل تنفيذ الإضافة أو الحذف.");
        }
        if (selectedChannel && selectedChannel.guildId !== guild.id) {
          return safeReply(interaction, "❌ لازم تختار روم من نفس السيرفر.");
        }
        if (mode === "list") {
          const listed = jailCfg.visibleChannelIds.map(id => guild.channels.cache.get(id)).filter(Boolean);
          return safeReply(interaction, listed.length ? `🔒 **الرومات المسموحة للسجين:**\n${listed.map(ch => `• ${ch}`).join("\n")}` : "📭 ما فيش رومات مسموحة حالياً. أضف روم من /اعدادات سجن.");
        }
        await interaction.deferReply({ ephemeral: true });
        if (mode === "add") {
          if (!jailCfg.visibleChannelIds.includes(selectedChannel.id)) jailCfg.visibleChannelIds.push(selectedChannel.id);
          await ensureJailRole(guild);
          await syncJailChannelOverwrites(guild, selectedChannel);
          saveGuildSettings();
          return interaction.editReply(`✅ تمت إضافة ${selectedChannel} لقائمة الرومات المسموحة للسجين. تم تحديث الروم والتصنيف التابع له فقط.`);
        }
        if (mode === "remove") {
          jailCfg.visibleChannelIds = jailCfg.visibleChannelIds.filter(id => id !== selectedChannel.id);
          await syncJailChannelOverwrites(guild, selectedChannel);
          saveGuildSettings();
          return interaction.editReply(`🗑️ تم حذف ${selectedChannel} من الرومات المسموحة للسجين.`);
        }
        if (mode === "clear") {
          jailCfg.visibleChannelIds = [];
          await syncJailChannelOverwrites(guild);
          saveGuildSettings();
          return interaction.editReply("✅ تم مسح قائمة الرومات المسموحة وتحديث صلاحيات السجناء.");
        }
        return interaction.editReply("❌ إجراء غير معروف. جرّب الأمر من جديد.");
      }
      if (action === "الوان") {
        const target = interaction.options.getChannel("الروم", true);
        const roleIds = [];
        for (let i = 1; i <= 12; i++) {
          const role = interaction.options.getRole(`لون${i}`);
          if (role && !roleIds.includes(role.id)) roleIds.push(role.id);
        }
        if (!roleIds.length) return safeReply(interaction, "❌ لازم تختار رتبة لون واحدة على الأقل.");
        cfg.colors = { channelId: target.id, roleIds };
        saveGuildSettings();
        return safeReply(interaction, `✅ تم إعداد لوحة الألوان.\n**الروم:** ${target}\n**عدد رتب الألوان:** ${roleIds.length}\nاستعمل /الوان لإرسال اللوحة.`);
      }
      if (action === "رتب_تلقائية") {
        const mode = interaction.options.getString("الإجراء", true);
        const role = interaction.options.getRole("الرتبة");
        cfg.autoRoles ||= { roleIds: [] };
        cfg.autoRoles.roleIds ||= [];
        if (mode === "add") {
          if (!role) return safeReply(interaction, "❌ اختار الرتبة اللي تبي تضيفها.");
          if (role.managed || role.position >= guild.members.me.roles.highest.position) return safeReply(interaction, "❌ ما نقدرش نعطي الرتبة هذي. ارفع رتبة البوت فوقها وتأكد إنها مش رتبة مُدارة.");
          if (cfg.autoRoles.roleIds.includes(role.id)) return safeReply(interaction, "ℹ️ الرتبة موجودة بالفعل في قائمة الرتب التلقائية.");
          if (cfg.autoRoles.roleIds.length >= 10) return safeReply(interaction, "❌ الحد الأقصى 10 رتب تلقائية لكل سيرفر.");
          cfg.autoRoles.roleIds.push(role.id);
          saveGuildSettings();
          return safeReply(interaction, `✅ تمت إضافة ${role} للرتب التلقائية. ستُعطى للأعضاء الجدد.`);
        }
        if (mode === "remove") {
          if (!role) return safeReply(interaction, "❌ اختار الرتبة اللي تبي تحذفها.");
          cfg.autoRoles.roleIds = cfg.autoRoles.roleIds.filter(id => id !== role.id);
          saveGuildSettings();
          return safeReply(interaction, `🗑️ تم حذف ${role} من الرتب التلقائية.`);
        }
        if (mode === "clear") {
          cfg.autoRoles.roleIds = [];
          saveGuildSettings();
          return safeReply(interaction, "✅ تم مسح كل الرتب التلقائية.");
        }
        const roles = cfg.autoRoles.roleIds.map(id => guild.roles.cache.get(id)).filter(Boolean);
        return safeReply(interaction, roles.length ? `🎖️ **الرتب التلقائية:**\n${roles.map(r => `• ${r}`).join("\n")}` : "📭 ما فيش رتب تلقائية مضبوطة. استعمل إضافة لإعدادها.");
      }
      if (action === "ردود_تلقائية") {
        const mode = interaction.options.getString("الإجراء", true);
        const trigger = interaction.options.getString("الكلمة")?.trim();
        const response = interaction.options.getString("الرد")?.trim();
        cfg.autoReplies ||= [];
        if (mode === "add") {
          if (!trigger || !response) return safeReply(interaction, "❌ في إضافة رد لازم تكتب الكلمة والرد مع بعض.");
          if (cfg.autoReplies.some(item => String(item.trigger).toLocaleLowerCase() === trigger.toLocaleLowerCase())) return safeReply(interaction, "❌ الكلمة هذي عندها رد تلقائي بالفعل. احذف الرد القديم أولاً.");
          if (cfg.autoReplies.length >= 25) return safeReply(interaction, "❌ وصلت للحد الأقصى: 25 رد تلقائي لكل سيرفر.");
          cfg.autoReplies.push({ trigger, response });
          saveGuildSettings();
          return safeReply(interaction, `✅ تمت إضافة الرد التلقائي.\n**عند كتابة:** ${trigger}\n**يرد البوت:** ${response}`);
        }
        if (mode === "remove") {
          if (!trigger) return safeReply(interaction, "❌ اكتب الكلمة اللي تبي تحذف ردها.");
          const before = cfg.autoReplies.length;
          cfg.autoReplies = cfg.autoReplies.filter(item => String(item.trigger).toLocaleLowerCase() !== trigger.toLocaleLowerCase());
          saveGuildSettings();
          return safeReply(interaction, before === cfg.autoReplies.length ? "❌ ما لقيتش رد مربوط بالكلمة هذي." : `🗑️ تم حذف الرد التلقائي للكلمة: **${trigger}**`);
        }
        if (mode === "clear") {
          cfg.autoReplies = [];
          saveGuildSettings();
          return safeReply(interaction, "✅ تم مسح كل الردود التلقائية.");
        }
        return safeReply(interaction, cfg.autoReplies.length ? `💬 **الردود التلقائية:**\n${cfg.autoReplies.map((item, i) => `${i + 1}. **${item.trigger}** ← ${item.response}`).join("\n")}` : "📭 ما فيش ردود تلقائية مضبوطة.");
      }
      if (action === "سماح") {
        const mode = interaction.options.getString("الإجراء", true);
        const user = interaction.options.getUser("عضو");
        const role = interaction.options.getRole("الرتبة");
        if (!user && !role) return safeReply(interaction, "❌ حدد عضواً أو رتبة.");
        const id = user?.id || role?.id;
        const key = user ? "Users" : "Roles";
        const global = cfg.globalCommandPermissions ||= { allowUsers: [], allowRoles: [], denyUsers: [], denyRoles: [] };
        if (mode === "clear") {
          global.allowUsers = (global.allowUsers || []).filter(x => x !== id);
          global.allowRoles = (global.allowRoles || []).filter(x => x !== id);
          global.denyUsers = (global.denyUsers || []).filter(x => x !== id);
          global.denyRoles = (global.denyRoles || []).filter(x => x !== id);
        } else {
          const list = global[`${mode}${key}`] ||= [];
          const other = global[`${mode === "allow" ? "deny" : "allow"}${key}`] ||= [];
          global.allowUsers ||= []; global.allowRoles ||= []; global.denyUsers ||= []; global.denyRoles ||= [];
          other.splice(0, other.length, ...other.filter(x => x !== id));
          if (!list.includes(id)) list.push(id);
        }
        saveGuildSettings();
        const subject = user ? `<@${id}>` : `<@&${id}>`;
        return safeReply(interaction, mode === "clear" ? `✅ تمت إزالة قاعدة ${subject}.` : `✅ تم ${mode === "allow" ? "السماح" : "منع"} ${subject} من جميع أوامر NEXUS.`);
      }
      if (action === "ترحيب") {
        const target = interaction.options.getChannel("الروم", true);
        const msg = interaction.options.getString("الرسالة");
        cfg.welcome.channelId = target.id;
        if (msg) cfg.welcome.message = msg;
        saveGuildSettings();
        return safeReply(interaction, `✅ تم إعداد الترحيب في ${target}. المتغيرات: {user} و {server} و {count}`);
      }
      if (action === "صلاحيات") {
        const targetCommand = interaction.options.getString("الأمر", true).replace(/^\//, "");
        const mode = interaction.options.getString("الإجراء", true);
        const user = interaction.options.getUser("عضو");
        const role = interaction.options.getRole("الرتبة");
        if (mode !== "clear" && !user && !role) return safeReply(interaction, "❌ حدد عضواً أو رتبة على الأقل.");
        if (mode === "clear") { delete cfg.commandPermissions[targetCommand]; saveGuildSettings(); return safeReply(interaction, `✅ تمت إزالة قواعد الصلاحيات للأمر ${targetCommand}.`); }
        const rule = cfg.commandPermissions[targetCommand] ||= { allowUsers: [], allowRoles: [], denyUsers: [], denyRoles: [] };
        const list = mode === "allow" ? (user ? rule.allowUsers : rule.allowRoles) : (user ? rule.denyUsers : rule.denyRoles);
        const id = user?.id || role?.id;
        if (!list.includes(id)) list.push(id);
        saveGuildSettings();
        return safeReply(interaction, `✅ تم ${mode === "allow" ? "السماح" : "منع"} ${user ? `<@${id}>` : `<@&${id}>`} من استعمال /${targetCommand}.`);
      }
      const lines = [`**لوقات الإشراف:** ${(cfg.logs.moderationChannelId || cfg.logs.channelId) ? `<#${cfg.logs.moderationChannelId || cfg.logs.channelId}>` : "الروم الافتراضي"}`, `**لوقات التكتات:** ${cfg.logs.ticketChannelId ? `<#${cfg.logs.ticketChannelId}>` : "الروم الافتراضي الثابت"}`, `**لوقات الرسائل:** ${cfg.logs.messagesChannelId ? `<#${cfg.logs.messagesChannelId}>` : "غير مضبوطة"}`, `**الترحيب:** ${cfg.welcome.channelId ? `<#${cfg.welcome.channelId}>` : "الروم الافتراضي"}`, `**لوحة الألوان:** ${cfg.colors?.channelId ? `<#${cfg.colors.channelId}>` : "غير مضبوطة"} (${(cfg.colors?.roleIds || []).length} رتب)`, `**الرتب التلقائية:** ${(cfg.autoRoles?.roleIds || []).length} رتب`, `**الردود التلقائية:** ${(cfg.autoReplies || []).length} ردود`, `**السماح العام:** ${(cfg.globalCommandPermissions?.allowUsers || []).length} أعضاء و ${(cfg.globalCommandPermissions?.allowRoles || []).length} رتب`, `**قواعد صلاحيات الأوامر الفردية:** ${Object.keys(cfg.commandPermissions).length} أمر`];
      return safeReply(interaction, lines.join("\n"));
    }

    if (!checkConfiguredCommandPermission(guild.id, commandName, member) && !canManageBotSettings(member)) {
      return safeReply(interaction, "❌ ما عندكش صلاحية استعمال الأمر هذا في السيرفر.");
    }

    if (commandName === "سجن" || commandName === "فك_سجن") {
      if (!member.permissions.has(PermissionFlagsBits.ManageGuild) && !member.permissions.has(PermissionFlagsBits.Administrator) && !hasAdmin(member)) {
        return safeReply(interaction, "❌ أمر السجن وفك السجن للإدارة فقط.");
      }
      const user = interaction.options.getUser("عضو", true);
      const target = await guild.members.fetch(user.id).catch(() => null);
      if (!target) return safeReply(interaction, "❌ العضو مش موجود في السيرفر.");
      return commandName === "سجن" ? jailMember(interaction, target) : releaseJailedMember(interaction, target);
    }

    if (commandName === "تحدث_باسم_بوت") {
      if (!member.permissions.has(PermissionFlagsBits.ManageGuild) && !member.permissions.has(PermissionFlagsBits.Administrator) && !hasAdmin(member)) {
        return safeReply(interaction, "❌ الأمر هذا للإدارة فقط.");
      }
      const text = interaction.options.getString("الرسالة", true).trim();
      if (!text) return safeReply(interaction, "❌ اكتب الرسالة أولاً.");
      await channel.send({ content: text, allowedMentions: { parse: [] } });
      return safeReply(interaction, "✅ تم إرسال الرسالة باسم NEXUS.");
    }

    if (commandName === "اختصارات") {
      if (!hasAdmin(member) && !hasExplicitCommandAllow(guild.id, commandName, member) && !member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return safeReply(interaction, "❌ إدارة الاختصارات للإدارة فقط.");
      }
      const action = interaction.options.getSubcommand();
      const guildShortcuts = commandShortcuts[guild.id] || (commandShortcuts[guild.id] = {});

      if (action === "إضافة") {
        const rawAliases = interaction.options.getString("الاختصارات", true);
        const target = interaction.options.getString("الأمر", true);
        const aliases = [...new Set(rawAliases.split(/[,،\s]+/u).map(alias => alias.trim().toLowerCase()).filter(Boolean))];
        if (!aliases.length) {
          return safeReply(interaction, "❌ اكتب اختصار واحد على الأقل.");
        }
        const invalid = aliases.filter(alias => !/^[\p{L}\p{N}_-]{1,32}$/u.test(alias));
        if (invalid.length) {
          return safeReply(interaction, `❌ الاختصارات التالية غير صالحة: ${invalid.map(alias => `\`${alias}\``).join("، ")}\nاستخدم كلمات بدون رموز، وافصل بينها بفاصلة أو مسافة.`);
        }
        const reserved = aliases.filter(alias => SHORTCUT_TARGETS.includes(alias));
        if (reserved.length) {
          return safeReply(interaction, `❌ الأسماء التالية مستخدمة كأوامر أساسية: ${reserved.map(alias => `\`${alias}\``).join("، ")}`);
        }
        const existing = aliases.filter(alias => guildShortcuts[alias]);
        if (existing.length) {
          return safeReply(interaction, `❌ الاختصارات التالية موجودة من قبل: ${existing.map(alias => `\`${alias}\``).join("، ")}\nاحذفها أولاً لو تبي تبدّل الأمر المرتبط بها.`);
        }
        for (const alias of aliases) guildShortcuts[alias] = target;
        saveCommandShortcuts();
        return safeReply(interaction, `✅ تمت إضافة **${aliases.length}** اختصار/اختصارات للأمر **${target}**:\n${aliases.map(alias => `• \`${alias}\``).join("\n")}\n\nتقدر تستعمل أي واحد منها في الشات.`);
      }

      if (action === "حذف") {
        const alias = interaction.options.getString("الاختصار", true).trim().toLowerCase();
        if (!guildShortcuts[alias]) return safeReply(interaction, "❌ الاختصار هذا مش موجود.");
        delete guildShortcuts[alias];
        if (Object.keys(guildShortcuts).length === 0) delete commandShortcuts[guild.id];
        saveCommandShortcuts();
        return safeReply(interaction, `🗑️ تم حذف الاختصار **${alias}**.`);
      }

      if (action === "عرض") {
        const entries = Object.entries(guildShortcuts);
        if (!entries.length) return safeReply(interaction, "📭 ما فيش اختصارات مخصصة حالياً. استعمل `/اختصارات إضافة` لإضافة واحد.");
        const lines = entries.map(([alias, target]) => `• \`${alias}\` ← \`${target}\``);
        return safeReply(interaction, `📚 **اختصارات السيرفر:**\n${lines.join("\n")}`);
      }
    }

    if (commandName === "فويس_اعداد") {
      if (!member.permissions.has(PermissionFlagsBits.ManageGuild) && !hasAdmin(member) && !hasExplicitCommandAllow(guild.id, commandName, member)) {
        return safeReply(interaction, "❌ إعداد نظام الفويسات للإدارة فقط.");
      }
      const creator = interaction.options.getChannel("روم_الانشاء", true);
      const category = interaction.options.getChannel("التصنيف", true);
      const panel = interaction.options.getChannel("قناة_اللوحة", true);
      const data = getTempVoiceGuildData(guild.id);
      const oldConfig = data.config || {};
      data.config = {
        creatorChannelId: creator.id,
        categoryId: category.id,
        panelChannelId: panel.id,
        panelMessageId: oldConfig.panelChannelId === panel.id ? oldConfig.panelMessageId : null
      };
      saveTempVoiceData();
      const sharedPanel = await postTempVoicePanel(guild);
      return safeReply(interaction,
        `✅ تم إعداد نظام الفويسات المؤقتة بلوحة واحدة مشتركة!\n` +
        `🎙️ روم الإنشاء: ${creator}\n📁 التصنيف: ${category}\n🎛️ لوحة التحكم: ${panel}\n` +
        `${sharedPanel ? `🔗 [الانتقال إلى اللوحة](https://discord.com/channels/${guild.id}/${panel.id}/${sharedPanel.id})\n` : ""}\n` +
        `أي عضو يدخل روم الإنشاء، ينفتح له روم خاص ويتنقل ليه تلقائياً. كل الأعضاء يستعملوا نفس اللوحة، والزر يتحكم في روم العضو الموجود فيه. ويتم حذف الروم بعد ما يفضى بـ10 ثواني.`
      );
    }

    if (commandName === "afk") {
      const reason = interaction.options.getString("reason", true).trim();
      afkUsers[interaction.user.id] = { reason, since: Date.now(), guildId: guild.id };
      saveAfkData();
      return interaction.reply({
        content: `💤 <@${interaction.user.id}> دخل وضع AFK.\n**السبب:** ${reason}`,
        allowedMentions: { users: [interaction.user.id] }
      });
    }

    if (commandName === "دخول") return voiceJoin(interaction);
    if (commandName === "خروج") return voiceLeave(interaction);

    if (commandName === "باند") {
      if (!hasAdmin(member) && !hasExplicitCommandAllow(guild.id, commandName, member)) return safeReply(interaction, "❌ الأمر هذا للإدارة فقط.");
      const user = interaction.options.getUser("عضو");
      const reason = interaction.options.getString("السبب") || "بدون سبب";
      await guild.members.ban(user.id, { reason });
      return safeReply(interaction, `🔨 تم حظر ${user.tag}.\nالسبب: ${reason}`);
    }

    if (commandName === "فك_باند") {
      if (!hasAdmin(member) && !hasExplicitCommandAllow(guild.id, commandName, member)) return safeReply(interaction, "❌ الأمر هذا للإدارة فقط.");
      const id = interaction.options.getString("ايدي");
      await guild.members.unban(id);
      return safeReply(interaction, "✅ تم فك الحظر عن العضو.");
    }

    if (commandName === "تايم") {
      if (!hasMod(member) && !hasExplicitCommandAllow(guild.id, commandName, member)) return safeReply(interaction, "❌ ما عندكش صلاحية استعمال الأمر.");
      const user = interaction.options.getUser("عضو");
      const duration = interaction.options.getString("المدة");
      const reason = interaction.options.getString("السبب") || "بدون سبب";
      const target = await guild.members.fetch(user.id);
      const ms = getDuration(duration);
      if (!ms) return safeReply(interaction, "❌ المدة غير صحيحة. مثال: 30m أو 2h أو 1d.");
      await target.timeout(ms, reason);
      return safeReply(interaction, `⏱️ تم إعطاء تايم لـ ${user.tag} لمدة ${parseDuration(duration)}.`);
    }

    if (commandName === "فك_تايم") {
      if (!hasMod(member) && !hasExplicitCommandAllow(guild.id, commandName, member)) return safeReply(interaction, "❌ ما عندكش صلاحية استعمال الأمر.");
      const user = interaction.options.getUser("عضو");
      const target = await guild.members.fetch(user.id);
      await target.timeout(null);
      return safeReply(interaction, `✅ تم فك التايم عن ${user.tag}.`);
    }

    if (commandName === "مسح") {
      if (!hasMod(member) && !hasExplicitCommandAllow(guild.id, commandName, member)) return safeReply(interaction, "❌ ما عندكش صلاحية استعمال الأمر.");
      const amount = interaction.options.getInteger("العدد");
      await interaction.deferReply({ ephemeral: true });
      const deleted = await channel.bulkDelete(amount, true);
      await sendLog("🧹 مسح رسائل", `**بواسطة:** <@${interaction.user.id}>\n**القناة:** <#${channel.id}>\n**عدد الرسائل:** ${deleted.size}`, 0xe67e22, guild.id);
      return interaction.editReply(`🧹 تم مسح ${deleted.size} رسالة.`);
    }

    if (commandName === "روليت") {
      await interaction.reply({ content: "🎡 جاري تجهيز الروليت...", ephemeral: true });
      await startRoulette(channel, interaction.user.id);
      return interaction.editReply("✅ تم إرسال الروليت في الشات.");
    }

    if (commandName === "الوان") {
      if (!hasAdmin(member) && !hasExplicitCommandAllow(guild.id, commandName, member)) return safeReply(interaction, "❌ الأمر هذا للإدارة فقط.");
      const colorConfig = getGuildSettings(guild.id).colors;
      if (!colorConfig?.channelId) return safeReply(interaction, "❌ إعداد لوحة الألوان ناقص. استعمل /اعدادات الوان وحدد الروم والرتب أولاً.");
      const colorChannel = await guild.channels.fetch(colorConfig.channelId).catch(() => null);
      if (!colorChannel) return safeReply(interaction, "❌ روم الألوان المحدد غير موجود.");
      await sendColorPanel(colorChannel);
      return safeReply(interaction, `✅ تم إرسال لوحة الألوان في ${colorChannel}.`);
    }

    if (commandName === "رول") {
      if (!hasAdmin(member) && !hasExplicitCommandAllow(guild.id, commandName, member)) return safeReply(interaction, "❌ الأمر هذا للإدارة فقط.");
      const user = interaction.options.getUser("عضو");
      const role = interaction.options.getRole("الرتبة");
      const target = await guild.members.fetch(user.id);
      await target.roles.add(role);
      return safeReply(interaction, `✅ تم إعطاء رتبة ${role.name} إلى ${user.tag}.`);
    }
    if (commandName === "رولات") {
      if (!hasAdmin(member) && !hasExplicitCommandAllow(guild.id, commandName, member) && !member.permissions.has(PermissionFlagsBits.Administrator)) return safeReply(interaction, "❌ الأمر هذا للإدارة فقط.");
      const user = interaction.options.getUser("عضو", true);
      const target = await guild.members.fetch(user.id);
      const roles = ["رتبة1", "رتبة2", "رتبة3", "رتبة4", "رتبة5"].map(name => interaction.options.getRole(name)).filter(Boolean);
      const unique = [...new Map(roles.map(role => [role.id, role])).values()];
      if (unique.some(role => role.managed || role.position >= guild.members.me.roles.highest.position)) return safeReply(interaction, "❌ فيه رتبة أعلى من رتبة البوت أو رتبة مُدارة.");
      await target.roles.add(unique);
      return safeReply(interaction, `✅ تم إعطاء ${unique.length} رتب إلى ${user.tag}: ${unique.map(role => role.name).join("، ")}`);
    }

    if (commandName === "قفل") {
      if (!hasMod(member) && !hasExplicitCommandAllow(guild.id, commandName, member)) return safeReply(interaction, "❌ ما عندكش صلاحية استعمال الأمر.");
      await channel.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: false });
      await sendLog("🔒 قفل الشات", `**بواسطة:** <@${interaction.user.id}>\n**القناة:** <#${channel.id}>`, 0xe74c3c, guild.id);
      return safeReply(interaction, "🔒 تم قفل الشات.");
    }

    if (commandName === "فتح") {
      if (!hasMod(member) && !hasExplicitCommandAllow(guild.id, commandName, member)) return safeReply(interaction, "❌ ما عندكش صلاحية استعمال الأمر.");
      await channel.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: null });
      await sendLog("🔓 فتح الشات", `**بواسطة:** <@${interaction.user.id}>\n**القناة:** <#${channel.id}>`, 0x2ecc71, guild.id);
      return safeReply(interaction, "🔓 تم فتح الشات.");
    }

    if (commandName === "اسم") {
      if (!hasMod(member) && !hasExplicitCommandAllow(guild.id, commandName, member)) return safeReply(interaction, "❌ ما عندكش صلاحية استعمال الأمر.");
      const user = interaction.options.getUser("عضو");
      const nickname = interaction.options.getString("الاسم");
      const target = await guild.members.fetch(user.id);
      await target.setNickname(nickname);
      return safeReply(interaction, `✅ تم تغيير اسم ${user.tag} إلى ${nickname}.`);
    }
  } catch (error) {
    console.error("خطأ في الأمر:", error);
    const detail = String(error?.rawError?.message || error?.message || "خطأ غير معروف").slice(0, 300);
    const code = error?.code ? ` (Discord code: ${error.code})` : "";
    const errorMessage = `❌ صار خطأ أثناء تنفيذ الأمر.${code}\nالتفاصيل: ${detail}\nراجع صلاحيات البوت وترتيب رتبته، ولو استمرت المشكلة ابعتلي نص الخطأ من Console.`;
    if (interaction.isRepliable()) {
      if (interaction.deferred || interaction.replied) {
        await interaction.followUp({ content: errorMessage, ephemeral: true }).catch(() => {});
      } else {
        await interaction.reply({ content: errorMessage, ephemeral: true }).catch(() => {});
      }
    }
  }
});

// =====================================
// أوامر الشات المختصرة + نظام AFK
// =====================================

client.on("channelCreate", async channel => {
  try {
    if (!channel.guild) return;
    const jailCfg = getGuildSettings(channel.guild.id).jail;
    if (jailCfg?.roleId) await syncJailChannelOverwrites(channel.guild, channel);
  } catch (error) {
    console.error("تعذر تطبيق صلاحيات السجن على روم جديد:", error);
  }
});

client.on("messageCreate", async message => {
  try {
    if (message.author.bot || !message.guild) return;

    // لا يرد البوت على أي رسالة يرسلها العضو المسجون.
    const jailCfgForMessage = getGuildSettings(message.guild.id).jail || {};
    const jailRoleForMessage = jailCfgForMessage.roleId
      ? message.guild.roles.cache.get(jailCfgForMessage.roleId)
      : null;
    const authorIsJailed = Boolean(jailCfgForMessage.members?.[message.author.id]) ||
      Boolean(jailRoleForMessage && message.member?.roles?.cache?.has(jailRoleForMessage.id));
    if (authorIsJailed) return; // تجاهل الرسالة بالكامل دون ردود تلقائية أو AFK أو اختصارات.

    // إذا ذكر عضوٌ آخر شخصاً مسجوناً، يرسل البوت تنبيهاً.
    const mentionedJailed = [...message.mentions.members.values()].find(member =>
      Boolean(jailCfgForMessage.members?.[member.id]) ||
      Boolean(jailRoleForMessage && member.roles.cache.has(jailRoleForMessage.id))
    );
    if (mentionedJailed) {
      await message.reply({ content: `🔒 ${mentionedJailed} هذا عضو مسجون.`, allowedMentions: { parse: [] } });
    }

    // اختصار نظام التقييم: كتابة الاختصار المحدد تنشر رسالة التقييم في نفس الروم.
    const ratingShortcut = String(getGuildSettings(message.guild.id).rating.shortcut || "+").trim();
    if (ratingShortcut && message.content.trim() === ratingShortcut) {
      const result = await publishRatingPanel(message.guild, message.channel);
      if (result.ok) await message.delete().catch(() => {});
      else await message.reply(result.message).catch(() => {});
      return;
    }

    // الردود التلقائية المضبوطة لكل سيرفر (مطابقة كاملة دون حساسية لحالة الأحرف)
    const automaticReply = message.content.trim();
    const replyRules = getGuildSettings(message.guild.id).autoReplies || [];
    const matchedReply = replyRules.find(item => String(item.trigger || "").trim().toLocaleLowerCase() === automaticReply.toLocaleLowerCase());
    if (matchedReply) {
      await message.reply({ content: String(matchedReply.response || "").slice(0, 2000), allowedMentions: { parse: [] } });
    }

    // إزالة AFK تلقائياً عند إرسال العضو أي رسالة
    const authorId = message.author.id;
    const ownAfk = afkUsers[authorId];

    if (ownAfk) {
      const since = Number(ownAfk.since) || Date.now();
      const duration = Date.now() - since;
      delete afkUsers[authorId];
      saveAfkData();

      await message.reply({
        content: `🟢 رجع <@${authorId}> من وضع AFK بعد غياب دام **${formatAfkDuration(duration)}**.`,
        allowedMentions: { users: [authorId] }
      }).catch(error => console.error("خطأ في إعلان رجوع عضو AFK:", error));
    }

    // تنبيه عند منشن عضو في وضع AFK
    const mentionedAfkUsers = [];
    for (const [userId, afkData] of Object.entries(afkUsers)) {
      if (message.mentions.users.has(userId) && afkData.guildId === message.guild.id) {
        const reason = String(afkData.reason || "بدون سبب");
        mentionedAfkUsers.push(`💤 <@${userId}> حالياً AFK.\n**السبب:** ${reason}`);
      }
    }

    if (mentionedAfkUsers.length) {
      await message.reply({
        content: mentionedAfkUsers.join("\n\n"),
        allowedMentions: { parse: [] }
      }).catch(error => console.error("خطأ في رد AFK:", error));
    }

    const args = message.content.trim().split(/\s+/);
    const typedCommand = args[0].toLowerCase();
    const command = (commandShortcuts[message.guild.id] && commandShortcuts[message.guild.id][typedCommand]) || typedCommand;
    const target = getMentionedMember(message);
    if (!checkConfiguredCommandPermission(message.guild.id, command, message.member) && !canManageBotSettings(message.member)) {
      return message.reply("❌ ما عندكش صلاحية استعمال الأمر هذا في السيرفر.");
    }

    // أوامر المحفظة المختصرة: الصيغة [الاختصار] @عضو المبلغ
    if (["رصيدي", "تحويل", "إضافة_رصيد", "خصم"].includes(command)) {
      if (command === "رصيدي") {
        const balance = getWalletBalance(message.guild.id, message.author.id);
        const embed = new EmbedBuilder()
          .setColor(0x2ecc71).setTitle("💳 محفظتك")
          .setThumbnail(message.author.displayAvatarURL())
          .addFields(
            { name: "👤 العضو", value: `<@${message.author.id}>`, inline: true },
            { name: "💰 الرصيد", value: `**${formatWalletAmount(balance)}**`, inline: true }
          ).setFooter({ text: `محفظة ${message.guild.name}` }).setTimestamp();
        return message.channel.send({ embeds: [embed] });
      }

      const targetMember = target;
      const amountText = args.find((part, index) => index > 0 && /^\d+(?:[.,]\d+)?$/.test(part.replace(/,/g, ".")));
      const amount = parseWalletAmount(amountText?.replace(",", "."));
      if (!targetMember) return message.reply(`❌ الاستعمال: ${command} @عضو المبلغ`);
      if (!amount) return message.reply(`❌ الاستعمال: ${command} @عضو 10`);
      if (targetMember.user.bot) return message.reply("❌ ما تقدرش تستخدم المحفظة مع حساب بوت.");

      if (command === "إضافة_رصيد" || command === "خصم") {
        if (!canUseRestrictedCommand(message.member, message.guild.id, command)) {
          return message.reply(`❌ ما عندكش صلاحية استعمال أمر ${command}. الإدارة تقدر تسمح لك من إعدادات الصلاحيات.`);
        }
        const current = getWalletBalance(message.guild.id, targetMember.id);
        const updated = command === "إضافة_رصيد" ? current + amount : current - amount;
        if (command === "خصم" && current < amount) return message.reply(`❌ رصيد العضو غير كافٍ. رصيده الحالي: ${formatWalletAmount(current)}.`);
        if (!Number.isSafeInteger(updated) || updated < 0) return message.reply("❌ الرصيد النهائي غير صالح.");
        setWalletBalance(message.guild.id, targetMember.id, updated);
        const title = command === "خصم" ? "➖ تم خصم رصيد" : "➕ تمت إضافة رصيد";
        const label = command === "خصم" ? "المبلغ المخصوم" : "المبلغ المضاف";
        const embed = new EmbedBuilder().setColor(command === "خصم" ? 0xe67e22 : 0x2ecc71).setTitle(title)
          .addFields(
            { name: "👤 العضو", value: `<@${targetMember.id}>`, inline: true },
            { name: `💵 ${label}`, value: `**${formatWalletAmount(amount)}**`, inline: true },
            { name: "💰 الرصيد الجديد", value: `**${formatWalletAmount(updated)}**`, inline: false },
            { name: "بواسطة", value: `<@${message.author.id}>`, inline: true }
          ).setTimestamp();
        return message.channel.send({ embeds: [embed] });
      }

      const senderBalance = getWalletBalance(message.guild.id, message.author.id);
      if (targetMember.id === message.author.id) return message.reply("❌ ما تقدرش تحوّل رصيد لنفسك.");
      if (senderBalance < amount) return message.reply(`❌ رصيدك غير كافٍ. رصيدك الحالي: ${formatWalletAmount(senderBalance)}.`);
      const recipientBalance = getWalletBalance(message.guild.id, targetMember.id);
      if (!Number.isSafeInteger(recipientBalance + amount)) return message.reply("❌ الرصيد النهائي كبير جداً.");
      setWalletBalance(message.guild.id, message.author.id, senderBalance - amount);
      setWalletBalance(message.guild.id, targetMember.id, recipientBalance + amount);
      const embed = new EmbedBuilder().setColor(0x3498db).setTitle("💸 تم تحويل الرصيد")
        .addFields(
          { name: "من", value: `<@${message.author.id}>`, inline: true },
          { name: "إلى", value: `<@${targetMember.id}>`, inline: true },
          { name: "المبلغ", value: `**${formatWalletAmount(amount)}**`, inline: false }
        ).setTimestamp();
      return message.channel.send({ embeds: [embed] });
    }

    if (command === "سجن" || command === "فك_سجن") {
      if (!hasAdmin(message.member) && !hasExplicitCommandAllow(message.guild.id, command, message.member)) {
        return message.reply("❌ الأمر هذا للإدارة فقط.");
      }
      if (!target) return message.reply(`❌ الاستعمال: ${command} @عضو`);
      const guild = message.guild;
      const me = guild.members.me || await guild.members.fetch(client.user.id).catch(() => null);
      if (!me?.permissions.has(PermissionFlagsBits.ManageRoles) || !me.permissions.has(PermissionFlagsBits.ManageChannels)) {
        return message.reply("❌ البوت يحتاج صلاحية Manage Roles وManage Channels.");
      }
      if (command === "سجن") {
        if (target.id === guild.ownerId || target.user.bot || target.permissions.has(PermissionFlagsBits.Administrator)) {
          return message.reply("❌ ما نقدرش نسجن مالك السيرفر أو البوتات أو عضو عنده Administrator.");
        }
        if (target.roles.highest.position >= me.roles.highest.position ||
            (message.author.id !== guild.ownerId && target.roles.highest.position >= message.member.roles.highest.position)) {
          return message.reply("❌ رتبة العضو أعلى من رتبتك أو من رتبة البوت.");
        }
        const jailRole = await ensureJailRole(guild);
        const cfg = getGuildSettings(guild.id).jail;
        cfg.members ||= {};
        const jailReason = args.slice(1).join(" ") || "لم يتم تحديد سبب";
        cfg.members[target.id] ||= { channels: {}, since: Date.now(), moderatorId: message.author.id, reason: jailReason };
        cfg.members[target.id].moderatorId = message.author.id;
        cfg.members[target.id].reason = jailReason;
        if (!target.roles.cache.has(jailRole.id)) await target.roles.add(jailRole, `سجن بواسطة ${message.author.tag}`);
        await syncJailChannelOverwrites(guild, null, target.id);
        await sendConfiguredLog(guild.id, "jail", "jail", "🔒 سجن عضو", `**العضو:** <@${target.id}>\n**بواسطة:** <@${message.author.id}>\n**السبب:** ${jailReason}`, 0xe67e22);
        return message.reply(`🔒 تم سجن ${target}.`);
      }
      const cfg = getGuildSettings(guild.id).jail;
      const previousJail = cfg.members?.[target.id];
      const jailRole = cfg.roleId ? await guild.roles.fetch(cfg.roleId).catch(() => null) : null;
      if (!previousJail && !(jailRole && target.roles.cache.has(jailRole.id))) {
        return message.reply("ℹ️ العضو هذا مش مسجون.");
      }
      await restoreJailMemberOverwrites(guild, target);
      if (jailRole && target.roles.cache.has(jailRole.id)) await target.roles.remove(jailRole, `فك السجن بواسطة ${message.author.tag}`);
      await sendConfiguredLog(guild.id, "jail", "unjail", "🔓 فك سجن عضو", `**العضو:** <@${target.id}>\n**بواسطة:** <@${message.author.id}>\n**سبب السجن السابق:** ${previousJail?.reason || "غير محفوظ"}`, 0x2ecc71);
      return message.reply(`🔓 تم فك السجن عن ${target}.`);
    }

    if (command === "اعدادات_سجن") {
      if (!hasAdmin(message.member) && !message.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return message.reply("❌ إعدادات السجن للإدارة فقط.");
      }
      const action = (args[1] || "").toLocaleLowerCase();
      const selected = message.mentions.channels.first();
      const cfg = getGuildSettings(message.guild.id).jail;
      cfg.visibleChannelIds ||= [];
      if (["إضافة", "اضافة", "add"].includes(action)) {
        if (!selected) return message.reply("❌ الاستعمال: اعدادات_سجن إضافة #الروم");
        if (!cfg.visibleChannelIds.includes(selected.id)) cfg.visibleChannelIds.push(selected.id);
        await syncJailChannelOverwrites(message.guild);
        saveGuildSettings();
        return message.reply(`✅ تمت إضافة ${selected} إلى الرومات المسموحة للسجين.`);
      }
      if (["حذف", "remove", "delete"].includes(action)) {
        if (!selected) return message.reply("❌ الاستعمال: اعدادات_سجن حذف #الروم");
        cfg.visibleChannelIds = cfg.visibleChannelIds.filter(id => id !== selected.id);
        await syncJailChannelOverwrites(message.guild);
        saveGuildSettings();
        return message.reply(`✅ تم حذف ${selected} من الرومات المسموحة للسجين.`);
      }
      if (["مسح", "clear"].includes(action)) {
        cfg.visibleChannelIds = [];
        await syncJailChannelOverwrites(message.guild);
        saveGuildSettings();
        return message.reply("✅ تم مسح قائمة الرومات المسموحة للسجين.");
      }
      if (["عرض", "list"].includes(action)) {
        const channels = cfg.visibleChannelIds.map(id => message.guild.channels.cache.get(id)).filter(Boolean);
        return message.reply(channels.length ? `🔒 **الرومات المسموحة:**\n${channels.map(ch => `• ${ch}`).join("\n")}` : "📭 ما فيش رومات مسموحة حالياً.");
      }
      return message.reply("❌ الاستعمال: اعدادات_سجن إضافة #روم | حذف #روم | عرض | مسح");
    }

    if (command === "دخول") {
      const voiceChannel = message.member.voice.channel;
      if (!voiceChannel) return message.reply("❌ لازم تكون داخل روم صوتي أولاً.");
      joinVoiceChannel({
        channelId: voiceChannel.id,
        guildId: message.guild.id,
        adapterCreator: message.guild.voiceAdapterCreator,
        selfMute: true,
        selfDeaf: true
      });
      return message.reply("✅ دخلت الروم الصوتي.");
    }

    if (command === "خروج") {
      const connection = getVoiceConnection(message.guild.id);
      if (!connection) return message.reply("❌ البوت مش داخل روم صوتي.");connection.destroy();
      return message.reply("✅ طلعت من الروم الصوتي.");
    }

    if (["باند"].includes(command)) {
      if (!hasAdmin(message.member) && !hasExplicitCommandAllow(message.guild.id, command, message.member)) return message.reply("❌ الأمر هذا للإدارة فقط.");
      if (!target) return message.reply("❌ لازم تعمل منشن للعضو.");
      const reason = args.slice(2).join(" ") || "بدون سبب";
      await target.ban({ reason });
      return message.reply(`🔨 تم حظر ${target.user.tag}.`);
    }

    if (["فك_باند"].includes(command)) {
      if (!hasAdmin(message.member) && !hasExplicitCommandAllow(message.guild.id, command, message.member)) return message.reply("❌ الأمر هذا للإدارة فقط.");
      const id = args[1]?.replace(/[<@!>]/g, "");
      if (!id) return message.reply("❌ اكتب ايدي العضو.");
      await message.guild.members.unban(id);
      return message.reply("✅ تم فك الحظر.");
    }

    if (command === "تايم") {
      if (!hasMod(message.member) && !hasExplicitCommandAllow(message.guild.id, command, message.member)) return message.reply("❌ ما عندكش صلاحية.");
      if (!target || !args[2]) return message.reply("❌ الاستعمال: تايم @عضو 30m");
      const ms = getDuration(args[2]);
      if (!ms) return message.reply("❌ المدة غير صحيحة. استعمل 30m أو 2h أو 1d.");
      await target.timeout(ms, "تايم من أمر الشات");
      return message.reply(`⏱️ تم إعطاء تايم لـ ${target.user.tag}.`);
    }

    if (["فك_تايم"].includes(command)) {
      if (!hasMod(message.member) && !hasExplicitCommandAllow(message.guild.id, command, message.member)) return message.reply("❌ ما عندكش صلاحية.");
      if (!target) return message.reply("❌ لازم تعمل منشن للعضو.");
      await target.timeout(null);
      return message.reply(`✅ تم فك التايم عن ${target.user.tag}.`);
    }

    if (command === "مسح") {
      if (!hasMod(message.member) && !hasExplicitCommandAllow(message.guild.id, command, message.member)) return message.reply("❌ ما عندكش صلاحية.");
      const amount = Number(args[1]);
      if (!Number.isInteger(amount) || amount < 1 || amount > 100) {
        return message.reply("❌ اكتب عدد من 1 إلى 100. مثال: مسح 10");
      }
      const deleted = await message.channel.bulkDelete(amount, true);
      await sendLog("🧹 مسح رسائل", `**بواسطة:** <@${message.author.id}>\n**القناة:** <#${message.channel.id}>\n**عدد الرسائل:** ${deleted.size}`, 0xe67e22, message.guild.id);
      const reply = await message.channel.send(`🧹 تم مسح ${deleted.size} رسالة.`);
      setTimeout(() => reply.delete().catch(() => {}), 5000);
      return;
    }

    if (command === "روليت") return startRoulette(message.channel, message.author.id);

    if (command === "الوان") {
      if (!hasAdmin(message.member) && !hasExplicitCommandAllow(message.guild.id, command, message.member)) return message.reply("❌ الأمر هذا للإدارة فقط.");
      const colorConfig = getGuildSettings(message.guild.id).colors;
      if (!colorConfig?.channelId) return message.reply("❌ إعداد لوحة الألوان ناقص. استعمل /اعدادات الوان وحدد الروم والرتب أولاً.");
      const colorChannel = await message.guild.channels.fetch(colorConfig.channelId).catch(() => null);
      if (!colorChannel) return message.reply("❌ روم الألوان المحدد غير موجود.");
      await sendColorPanel(colorChannel);
      return message.reply(`✅ تم إرسال لوحة الألوان في ${colorChannel}.`);
    }

    if (command === "رول") {
      if (!hasAdmin(message.member) && !hasExplicitCommandAllow(message.guild.id, command, message.member)) return message.reply("❌ الأمر هذا للإدارة فقط.");
      const role = message.mentions.roles.first();
      if (!target || !role) return message.reply("❌ الاستعمال: رول @عضو @رتبة");
      await target.roles.add(role);
      return message.reply(`✅ تم إعطاء رتبة ${role.name} إلى ${target.user.tag}.`);
    }
    if (command === "رولات") {
      if (!hasAdmin(message.member) && !hasExplicitCommandAllow(message.guild.id, command, message.member)) return message.reply("❌ الأمر هذا للإدارة فقط.");
      const roles = [...message.mentions.roles.values()];
      if (!target || !roles.length) return message.reply("❌ الاستعمال: رولات @عضو @رتبة @رتبة...");
      const unique = [...new Map(roles.map(role => [role.id, role])).values()];
      if (unique.some(role => role.managed || role.position >= message.guild.members.me.roles.highest.position)) return message.reply("❌ فيه رتبة أعلى من رتبة البوت أو رتبة مُدارة.");
      await target.roles.add(unique);
      return message.reply(`✅ تم إعطاء ${unique.length} رتب إلى ${target.user.tag}.`);
    }

    if (["قفل"].includes(command)) {
      if (!hasMod(message.member) && !hasExplicitCommandAllow(message.guild.id, command, message.member)) return message.reply("❌ ما عندكش صلاحية.");
      await message.channel.permissionOverwrites.edit(message.guild.roles.everyone, { SendMessages: false });
      await sendLog("🔒 قفل الشات", `**بواسطة:** <@${message.author.id}>\n**القناة:** <#${message.channel.id}>`, 0xe74c3c, message.guild.id);
      return message.reply("🔒 تم قفل الشات.");
    }

    if (["فتح"].includes(command)) {
      if (!hasMod(message.member) && !hasExplicitCommandAllow(message.guild.id, command, message.member)) return message.reply("❌ ما عندكش صلاحية.");
      await message.channel.permissionOverwrites.edit(message.guild.roles.everyone, { SendMessages: null });
      await sendLog("🔓 فتح الشات", `**بواسطة:** <@${message.author.id}>\n**القناة:** <#${message.channel.id}>`, 0x2ecc71, message.guild.id);
      return message.reply("🔓 تم فتح الشات.");
    }

    if (command === "اسم") {
      if (!hasMod(message.member) && !hasExplicitCommandAllow(message.guild.id, command, message.member)) return message.reply("❌ ما عندكش صلاحية.");
      if (!target) return message.reply("❌ لازم تعمل منشن للعضو.");
      const nickname = args.slice(2).join(" ").trim();
      if (!nickname) return message.reply("❌ اكتب الاسم الجديد بعد المنشن.");
      if (nickname.length > 32) return message.reply("❌ الاسم طويل. الحد الأقصى 32 حرف.");
      await target.setNickname(nickname);
      return message.reply(`✅ تم تغيير اسم ${target.user.tag} إلى **${nickname}**.`);
    }


  } catch (error) {
    console.error("خطأ في أمر الشات:", error);
    message.reply("❌ صار خطأ. تأكد من صلاحيات البوت والرتب.").catch(() => {});
  }
});

// =====================================
// تشغيل البوت
// =====================================

client.once("ready", async () => {
  console.log(`✅ البوت اشتغل: ${client.user.tag}`);

  loadAfkData();
  loadTempVoiceData();
  loadCommandShortcuts();
  loadGuildSettings();

  // Register slash commands before doing optional per-server maintenance.
  await registerCommands();

  for (const guild of client.guilds.cache.values()) {
    (async () => {
      try {
        if (getGuildSettings(guild.id).jail.roleId) {
          await syncJailChannelOverwrites(guild).catch(error => console.error(`تعذر استعادة نظام السجن في ${guild.name}:`, error));
        }
        await ensureTicketCategory(guild).catch(error => console.error(`تعذر تجهيز تصنيف التكتات في ${guild.name}:`, error));
        if (getTempVoiceGuildData(guild.id).config?.panelChannelId) {
          await postTempVoicePanel(guild).catch(error => console.error(`تعذر تجهيز لوحة TempVoice في ${guild.name}:`, error));
        }
        await sendTicketPanel(guild).catch(error => console.error(`تعذر تحديث لوحة التكتات في ${guild.name}:`, error));
      } catch (error) {
        console.error(`خطأ أثناء تجهيز السيرفر ${guild.name} (${guild.id}):`, error);
      }
    })();
  }

  cleanupTempVoiceOnStartup().catch(error => console.error("تعذر تنظيف الفويسات المؤقتة عند التشغيل:", error));

  console.log("📋 نظام اللوقز جاهز.");
  console.log("🎉 نظام الترحيب جاهز.");
  console.log("🎫 نظام التكتات جاهز.");
  console.log("📄 نظام حفظ محادثات التكتات جاهز.");
  console.log("💤 نظام AFK جاهز.");
  console.log("🔤 نظام اختصارات الأوامر جاهز.");
  console.log("🎙️ نظام الفويسات المؤقتة TempVoice جاهز.");
});

client.on("error", error => console.error("Discord client error:", error));
client.on("shardError", error => console.error("Discord gateway shard error:", error));
client.on("shardDisconnect", (event, shardId) => console.error(`Discord shard ${shardId} disconnected:`, event?.code, event?.reason));
client.on("shardReconnecting", shardId => console.warn(`Discord shard ${shardId} reconnecting...`));

process.on("unhandledRejection", error => {
  console.error("Unhandled promise rejection (NEXUS continues running):", error);
});

client.login(TOKEN);