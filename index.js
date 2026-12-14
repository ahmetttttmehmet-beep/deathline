require('dotenv').config();
const express = require('express');
const app = express();
const PORT = process.env.PORT || 10000;
app.get('/', (req, res) => res.send('DEATHLINE Bot çalışıyor!'));
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Web sunucusu ${PORT} portunda başladı.`);
});
const {
  ActionRowBuilder,
  ActivityType,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  ModalBuilder,
  PermissionFlagsBits,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');

const { joinVoiceChannel, VoiceConnectionStatus, entersState } = require('@discordjs/voice');
const Database = require('better-sqlite3');

// VERİTABANI KURULUMU (Ses istatistikleri için)
const db = new Database('bot_veritabani.db');
db.prepare(`CREATE TABLE IF NOT EXISTS voice_times (userId TEXT PRIMARY KEY, totalMs INTEGER DEFAULT 0)`).run();

const token = process.env.DISCORD_TOKEN;
if (!token) throw new Error('DISCORD_TOKEN .env dosyasında tanımlanmalıdır.');

const categories = {
  cat_merge: '🤝 Sunucu Merge & Birleşme',
  cat_ally: '🤛 Klan Ally / İttifak',
  cat_partner: '🌐 İş Birliği & Partnerlik',
  cat_sikayet: '⚠️ Şikayet & Bildirim',
  cat_klan: '⚔️ Klan Alımı & Başvuru',
};
const AUTO_ROLE_ID = '1562236152520376352';

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildInvites,
  ],
  presence: {
    activities: [{ name: '💀 mcdeathline', type: ActivityType.Playing }],
    status: 'online',
  },
});

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const activeSessions = new Map(); // Ses sürelerini tutmak için hafıza

function ticketSlug(value) {
  const slug = value.toLowerCase()
    .replace(/[^a-z0-9\u00C0-\u024F]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 18);
  return slug || 'uye';
}

function parseDuration(str) {
  if (!str) return null;
  const regex = /^(\d+)([smhd])$/i;
  const match = str.match(regex);
  if (!match) return null;
  const num = parseInt(match[1], 10);
  const unit = match[2].toLowerCase();
  let ms = 0;
  if (unit === 's') ms = num * 1000;
  else if (unit === 'm') ms = num * 60 * 1000;
  else if (unit === 'h') ms = num * 60 * 60 * 1000;
  else if (unit === 'd') ms = num * 24 * 60 * 60 * 1000;
  return ms;
}

async function safeReply(interaction, content) {
  const payload = { content, ephemeral: true };
  if (interaction.deferred || interaction.replied) return interaction.followUp(payload).catch(() => {});
  return interaction.reply(payload).catch(() => {});
}

const curseWords = ['amk', 'aq', 'orospu', 'piç', 'sik', 'sikerim', 'sikik', 'orospu çocuğu', 'oç', 'kahpe', 'göt', 'yarrak', 'amcık', 'siktim', 'amina'];
const adKeywords = ['discord.gg/', 'discord.com/invite/', 't.me/', 'wa.me/'];

function isExcessiveCaps(text) {
  const letters = text.replace(/[^a-zA-ZçÇğĞıİöÖşŞüÜ]/g, '');
  if (letters.length < 5) return false;
  const uppercase = letters.replace(/[^A-ZÇĞİÖŞÜ]/g, '');
  return (uppercase.length / letters.length) > 0.5;
}

async function sendLog(guild, channelName, title, description, color = '#2b2d31') {
  const logChannel = guild.channels.cache.find(c => c.name === channelName);
  if (!logChannel) return;
  const embed = new EmbedBuilder().setColor(color).setTitle(title).setDescription(description).setTimestamp();
  logChannel.send({ embeds: [embed] }).catch(() => {});
}

function supportPanelEmbed() {
  return new EmbedBuilder()
    .setColor(0x5865F2)
    .setTitle('🛡️ DEATHLINE Destek & İletişim Merkezi')
    .setDescription('✨ Sunucumuzda yardıma mı ihtiyacınız var?\n\n💬 Size en uygun destek kategorisini aşağıdaki menüden seçerek anında bir destek talebi oluşturabilirsiniz. Profesyonel yetkili ekibimiz en kısa sürede sizinle ilgilenecektir!')
    .addFields({ name: '📌 Bilgilendirme', value: 'Destek talebi açtıktan sonra özel kanalınıza yönlendirileceksiniz. Lütfen sabırlı olun.', inline: false })
    .setTimestamp()
    .setFooter({ text: 'DEATHLINE • Destek Merkezi', iconURL: client.user?.displayAvatarURL() });
}

function makeSupportMenu() {
  return new StringSelectMenuBuilder()
    .setCustomId('support:category')
    .setPlaceholder('🎯 Lütfen bir destek kategorisi seçin...')
    .addOptions(Object.entries(categories).map(([value, label]) => ({ label, value })));
}

async function handleSupportPanel(interaction) {
  await interaction.deferReply({ ephemeral: true });
  const channel = interaction.options.getChannel('kanal', true);
  await channel.send({ embeds: [supportPanelEmbed()], components: [new ActionRowBuilder().addComponents(makeSupportMenu())] });
  await interaction.editReply({ content: `✅ Destek paneli başarıyla ${channel} kanalına gönderildi.` });
}

async function handleSupportSelection(interaction) {
  const selected = interaction.values[0];
  const category = categories[selected];
  if (!category) return safeReply(interaction, '❌ Seçtiğiniz destek kategorisi geçerli değil. Lütfen menüden yeniden seçim yapın.');

  const modal = new ModalBuilder()
    .setCustomId(`support:form:${selected}`)
    .setTitle(`${category} • Destek Formu`)
    .addComponents(
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('priority').setLabel('⚡ Öncelik Durumu').setPlaceholder('Örneğin: Düşük, Normal veya Acil').setStyle(TextInputStyle.Short).setMaxLength(100).setRequired(true)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('description').setLabel('📝 Sorununuz veya Talebiniz').setPlaceholder('Lütfen talebinizi anlaşılır ve ayrıntılı biçimde açıklayın.').setStyle(TextInputStyle.Paragraph).setMaxLength(1500).setRequired(true)),
    );
  await interaction.showModal(modal);
}

async function handleSupportForm(interaction) {
  const supportRoleId = process.env.SUPPORT_ROLE_ID;
  if (!supportRoleId || !interaction.guild.roles.cache.has(supportRoleId)) return safeReply(interaction, '⚠️ Destek sistemi şu anda kullanılamıyor. Lütfen sunucu yönetimine haber verin.');

  const categoryId = interaction.customId.split(':')[2];
  const category = categories[categoryId];
  const priority = interaction.fields.getTextInputValue('priority');
  const description = interaction.fields.getTextInputValue('description');
  await interaction.deferReply({ ephemeral: true });

  try {
    const channel = await interaction.guild.channels.create({
      name: `destek-${ticketSlug(interaction.user.username)}`,
      type: ChannelType.GuildText,
      parent: process.env.SUPPORT_CATEGORY_ID || undefined,
      topic: `${category} | ${interaction.user.tag} (${interaction.user.id})`,
      permissionOverwrites: [
        { id: interaction.guild.id, deny: [PermissionFlagsBits.ViewChannel] },
        { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks] },
        { id: supportRoleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks] },
        { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.EmbedLinks] },
      ],
    });

    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setTitle('🎫 Yeni Destek Talebi Oluşturuldu')
      .setDescription(`👋 Merhaba ${interaction.user}, destek talebiniz başarıyla açıldı! Profesyonel yetkili ekibimiz birazdan sizinle ilgilenecektir.`)
      .addFields(
        { name: '📂 Kategori', value: `\`${category}\``, inline: true },
        { name: '👤 Talep Sahibi', value: `${interaction.user} (\`${interaction.user.tag}\`)`, inline: true },
        { name: '⚡ Öncelik Durumu', value: `\`${priority}\``, inline: true },
        { name: '📝 Talep Açıklaması', value: `> ${description}` },
      ).setTimestamp().setFooter({ text: 'DEATHLINE • Destek Sistemi' });

    const closeButton = new ButtonBuilder().setCustomId(`support:close_request:${interaction.user.id}`).setLabel('Talebi Kapat').setEmoji('🔒').setStyle(ButtonStyle.Danger);

    await channel.send({
      content: `🔔 **Yeni Destek Talebi!**\n\n👤 **Talep Sahibi:** ${interaction.user}\n🛡️ **Yetkili Ekip:** <@&${supportRoleId}>\n\nLütfen talebi en kısa sürede inceleyin.`, 
      embeds: [embed],
      components: [new ActionRowBuilder().addComponents(closeButton)],
      allowedMentions: { roles: [supportRoleId], users: [interaction.user.id] },
    });

    sendLog(interaction.guild, 'ticket-log', '🎫 Ticket Açıldı', `**Kullanıcı:** ${interaction.user.tag}\n**Kategori:** ${category}\n**Kanal:** ${channel}`, '#57F287');
    await interaction.editReply({ content: `✅ Destek talebiniz başarıyla oluşturuldu: ${channel}. Ekibimiz en kısa sürede sizinle ilgilenecektir.` });
  } catch (error) {
    console.error('Destek kanalı oluşturulamadı:', error);
    await interaction.editReply({ content: '❌ Destek talebiniz oluşturulamadı. Lütfen daha sonra yeniden deneyin.' });
  }
}

async function handleCloseTicketRequest(interaction) {
  const supportRoleId = process.env.SUPPORT_ROLE_ID;
  const ownerId = interaction.customId.split(':')[2];
  const isAdmin = interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
  const hasSupportRole = supportRoleId && interaction.member?.roles?.cache?.has(supportRoleId);

  if (!isAdmin && !hasSupportRole) return safeReply(interaction, '⛔ Destek talebini yalnızca yetkili ekip kapatabilir!');

  const modal = new ModalBuilder().setCustomId(`support:close_modal:${ownerId}`).setTitle('🔒 Destek Talebini Kapat')
    .addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('reason').setLabel('💬 Kapatılma Sebebi').setPlaceholder('Lütfen ticketın kapatılma sebebini açıklayın.').setStyle(TextInputStyle.Paragraph).setMaxLength(500).setRequired(true)));
  await interaction.showModal(modal);
}

async function handleCloseTicketSubmit(interaction) {
  const ownerId = interaction.customId.split(':')[2];
  const reason = interaction.fields.getTextInputValue('reason');
  await interaction.reply({ content: '🔒 Destek talebi kapatılıyor...', ephemeral: true });

  let dmSent = true; let ticketOwner = null;
  try {
    ticketOwner = await client.users.fetch(ownerId);
    await ticketOwner.send(`🔒 **[${interaction.guild.name} • Destek Talebi Kapatıldı]**\n\n📌 Destek talebiniz yetkili ekibimiz tarafından kapatılmıştır.\n💬 **Kapatılma Sebebi:** ${reason}\n\n🛡️ Bizimle iletişime geçtiğiniz için teşekkür ederiz!`);
  } catch { dmSent = false; }

  sendLog(interaction.guild, 'ticket-log', '🔒 Ticket Kapatıldı', `**Kapatan:** ${interaction.user.tag}\n**Kanal:** ${interaction.channel.name}\n**Sebep:** ${reason}`, '#ED4245');
  await interaction.followUp({ content: `✅ Ticket kapatıldı. ${ticketOwner ? ticketOwner : `<@${ownerId}>`} adlı kullanıcıya bilgi verildi.`, ephemeral: true });
  setTimeout(() => interaction.channel?.delete('Yetkili kapatıldı').catch(() => {}), 5000);
}

async function handleAnnouncement(interaction) {
  await interaction.deferReply({ ephemeral: true });
  const message = interaction.options.getString('mesaj', true);
  let members;
  try { members = await interaction.guild.members.fetch(); } catch { return interaction.editReply('⚠️ Üyeler alınamadı.'); }

  const recipients = members.filter(m => !m.user.bot).map(m => m);
  if (recipients.length === 0) return interaction.editReply('⚠️ Sunucuda kimse yok.');
  
  const chunkSize = 100; const totalGroups = Math.ceil(recipients.length / chunkSize);
  await interaction.editReply(`🚀 DM Başladı!\n📊 Toplam Üye: **${recipients.length}** | Grup: **${totalGroups}**`);

  let totalSent = 0; let totalFailed = 0;
  for (let i = 0; i < totalGroups; i++) {
    const group = recipients.slice(i * chunkSize, (i + 1) * chunkSize);
    let gS = 0; let gF = 0;
    for (const m of group) {
      try { await m.send(`📢 **[${interaction.guild.name} • Duyuru]**\n\n${message}`); gS++; totalSent++; } catch { gF++; totalFailed++; }
      await pause(1100);
    }
    await interaction.followUp({ content: `📦 **Grup ${i + 1}/${totalGroups}** | Başarılı: **${gS}**, Hata: **${gF}**`, ephemeral: true }).catch(() => {});
    if (i < totalGroups - 1) await pause(3000);
  }
  await interaction.followUp({ content: `🎉 **BİTTİ!**\n✅ Gönderilen: **${totalSent}**\n❌ Hata: **${totalFailed}**`, ephemeral: true }).catch(() => {});
}

async function handleClanPanel(interaction) {
  await interaction.deferReply({ ephemeral: true });
  const channel = interaction.options.getChannel('kanal', true);
  const embed = new EmbedBuilder().setColor(0x3498DB).setTitle('⚔️ DEATHLINE Klan Alım Merkezi').setDescription('Güçlü kadromuza katılmak ister misiniz?\n\nAşağıdaki butona tıklayarak başvuru yapın.').addFields({ name: '📋 Şartlar', value: '• Mikrofon\n• Tier\n• Aktiflik' });
  const btn = new ButtonBuilder().setCustomId('clan:apply').setLabel('Klan Başvurusu Yap').setStyle(ButtonStyle.Primary).setEmoji('⚔️');
  await channel.send({ embeds: [embed], components: [new ActionRowBuilder().addComponents(btn)] });
  await interaction.editReply({ content: `✅ Klan paneli ${channel} kanalına gönderildi.` });
}

async function handleClanApply(interaction) {
  const modal = new ModalBuilder().setCustomId('clan:application').setTitle('⚔️ Klan Başvuru Formu')
    .addComponents(
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('about').setLabel('Oyun İçi Adınız & Yaşınız').setStyle(TextInputStyle.Short).setRequired(true)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('tier').setLabel('Tier Seviyeniz Nedir?').setStyle(TextInputStyle.Short).setRequired(true)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('activity').setLabel('Günlük Aktiflik Süreniz').setStyle(TextInputStyle.Short).setRequired(true)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('voice').setLabel('Sesli sohbette aktif misiniz?').setStyle(TextInputStyle.Short).setRequired(true)),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('experience').setLabel('Kısaca kendinizden bahsedin').setStyle(TextInputStyle.Paragraph).setRequired(true)),
    );
  await interaction.showModal(modal);
}

async function handleClanApplication(interaction) {
  const logChannelId = process.env.CLAN_LOG_CHANNEL_ID;
  const logChannel = logChannelId && await interaction.guild.channels.fetch(logChannelId).catch(() => null);
  if (!logChannel || !logChannel.isTextBased()) return safeReply(interaction, '⚠️ Log kanalı bulunamadı.');

  const embed = new EmbedBuilder().setColor(0x3498DB).setTitle('📋 Yeni Klan Başvurusu').setDescription(`${interaction.user} başvurdu.`)
    .addFields(
      { name: 'Oyuncu & Yaş', value: `\`${interaction.fields.getTextInputValue('about')}\``, inline: true },
      { name: 'Tier', value: `\`${interaction.fields.getTextInputValue('tier')}\``, inline: true },
      { name: 'Aktiflik', value: `\`${interaction.fields.getTextInputValue('activity')}\``, inline: true },
      { name: 'Ses', value: `\`${interaction.fields.getTextInputValue('voice')}\`` },
      { name: 'Deneyim', value: `> ${interaction.fields.getTextInputValue('experience')}` },
    ).setFooter({ text: `ID: ${interaction.user.id}` });

  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`clan:approve:${interaction.user.id}`).setLabel('Onayla').setStyle(ButtonStyle.Success).setEmoji('✅'),
    new ButtonBuilder().setCustomId(`clan:reject:${interaction.user.id}`).setLabel('Reddet').setStyle(ButtonStyle.Danger).setEmoji('❌')
  );
  await logChannel.send({ embeds: [embed], components: [buttons] });
  await interaction.reply({ content: '✅ Başvurunuz iletildi.', ephemeral: true });
}

async function handleClanDecision(interaction) {
  const reviewRoleId = process.env.CLAN_REVIEW_ROLE_ID;
  const isAdmin = interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
  const hasReviewRole = reviewRoleId && interaction.member?.roles?.cache?.has(reviewRoleId);
  if (!isAdmin && !hasReviewRole) return safeReply(interaction, '⛔ Yetkiniz yok.');

  const [namespace, decision, userId] = interaction.customId.split(':');
  const approved = decision === 'approve';
  await interaction.deferUpdate();

  let applicant = null; let dmSent = true;
  try {
    applicant = await client.users.fetch(userId);
    await applicant.send(approved ? `🎉 Tebrikler! Başvurunuz ONAYLANDI. Ticket açın.` : `❌ Üzgünüz, başvurunuz REDDEDİLDİ.`);
  } catch { dmSent = false; }

  const embed = EmbedBuilder.from(interaction.message.embeds[0]).addFields({ name: '📌 Karar', value: `${approved ? '✅ Onaylandı' : '❌ Reddedildi'} | Yetkili: ${interaction.user}` });
  await interaction.message.edit({ embeds: [embed], components: [] });
}

async function handleYardimCommand(interaction) {
  const embed = new EmbedBuilder().setColor(0x5865F2).setTitle('📜 Komut Menüsü')
    .addFields(
      { name: '🧹 /sil <sayı>', value: 'Mesaj siler.' },
      { name: '💥 /nuke', value: 'Kanalı sıfırlar.' },
      { name: '🔇 /mute <kullanıcı> <süre>', value: 'Susturur.' },
      { name: '🔨 /ban <kullanıcı> [sebep]', value: 'Yasaklar.' },
      { name: '🎉 /çekiliş', value: 'Çekiliş yapar.' },
      { name: '🎫 /destek-panel', value: 'Ticket kurar.' },
      { name: '🎙️ /sestop', value: 'Sestekilerin süresini gösterir.' },
    );
  await interaction.reply({ embeds: [embed], ephemeral: true });
}

async function handleSilCommand(interaction) {
  if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageMessages)) return safeReply(interaction, '⛔ Yetkiniz yok.');
  const count = interaction.options.getInteger('sayi', true);
  await interaction.deferReply({ ephemeral: true });
  try { const deleted = await interaction.channel.bulkDelete(count, true); await interaction.editReply(`🧹 **${deleted.size}** mesaj silindi.`); } 
  catch { await interaction.editReply('❌ Silinemedi.'); }
}

async function handleNukeCommand(interaction) {
  if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageChannels)) return safeReply(interaction, '⛔ Yetkiniz yok.');
  const channel = interaction.channel; const position = channel.position;
  await interaction.reply({ content: '💥 Sıfırlanıyor...', ephemeral: true });
  const newChannel = await channel.clone(); await channel.delete(); await newChannel.setPosition(position);
  await newChannel.send({ embeds: [new EmbedBuilder().setColor(0xFF0000).setTitle('💥 Kanal Sıfırlandı!').setImage('https://media.giphy.com/media/XUFPGrX5Zis6Y/giphy.gif')] });
}

async function handleMuteCommand(interaction) {
  if (!interaction.memberPermissions.has(PermissionFlagsBits.ModerateMembers)) return safeReply(interaction, '⛔ Yetkiniz yok.');
  const target = interaction.options.getMember('kullanici');
  const timeStr = interaction.options.getString('sure', true);
  const durationMs = parseDuration(timeStr);
  if (!target || !durationMs) return safeReply(interaction, '⚠️ Geçersiz işlem.');
  await target.timeout(durationMs, `Mute: ${interaction.user.tag}`);
  await interaction.reply({ content: `🔇 ${target} **${timeStr}** susturuldu.` });
}

async function handleBanCommand(interaction) {
  if (!interaction.memberPermissions.has(PermissionFlagsBits.BanMembers)) return safeReply(interaction, '⛔ Yetkiniz yok.');
  const target = interaction.options.getMember('kullanici');
  const reason = interaction.options.getString('sebep') || 'Belirtilmedi';
  if (!target || !target.bannable) return safeReply(interaction, '❌ Yasaklanamaz.');
  await target.ban({ reason });
  await interaction.reply({ content: `🔨 **${target.user.tag}** yasaklandı. Sebep: ${reason}` });
}

async function handleCekilisCommand(interaction) {
  if (!interaction.memberPermissions.has(PermissionFlagsBits.Administrator)) return safeReply(interaction, '⛔ Yetkiniz yok.');
  const prize = interaction.options.getString('odul', true);
  const winnerCount = interaction.options.getInteger('kazanan_sayisi', true);
  const durationMs = parseDuration(interaction.options.getString('sure', true));
  if (!durationMs) return safeReply(interaction, '⚠️ Geçersiz süre.');

  const endTime = Math.floor((Date.now() + durationMs) / 1000);
  const embed = new EmbedBuilder().setColor(0xF1C40F).setTitle(`🎉 ÇEKİLİŞ: ${prize}`).setDescription(`Katılmak için 🎉 tıkla!\n\n🏆 Kazanan: \`${winnerCount}\`\n⏰ Bitiş: <t:${endTime}:R>`);
  await interaction.reply({ content: 'Başlatıldı!', ephemeral: true });
  const msg = await interaction.channel.send({ embeds: [embed] }); await msg.react('🎉');

  setTimeout(async () => {
    const fetched = await interaction.channel.messages.fetch(msg.id);
    const users = await fetched.reactions.cache.get('🎉').users.fetch();
    const eligible = users.filter(u => !u.bot).map(u => u);
    if (eligible.length === 0) return interaction.channel.send('Katılım olmadı.');
    const winners = []; for (let i=0; i<Math.min(winnerCount, eligible.length); i++) winners.push(eligible.splice(Math.floor(Math.random()*eligible.length), 1)[0]);
    await fetched.edit({ embeds: [new EmbedBuilder().setColor(0x2ECC71).setTitle(`🎉 BİTTİ: ${prize}`).setDescription(`🏆 Kazananlar: ${winners.join(', ')}`)] });
    await interaction.channel.send(`Tebrikler ${winners.join(', ')}!`);
  }, durationMs);
}

// ==========================================
// SES DURUM KOMUTU (/sestop)
// ==========================================
client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand() || interaction.commandName !== 'sestop') return;
  await interaction.deferReply();

  const voiceChannels = interaction.guild.channels.cache.filter(c => c.type === ChannelType.GuildVoice);
  let activeUsersText = '';

  voiceChannels.forEach(channel => {
    const members = channel.members.filter(m => !m.user.bot);
    if (members.size > 0) {
      activeUsersText += `\n**🔊 ${channel.name}**\n`;
      members.forEach(member => {
        const sessionKey = `${interaction.guild.id}-${member.id}`;
        let durationMs = 0;
        if (activeSessions.has(sessionKey)) durationMs = Date.now() - activeSessions.get(sessionKey);
        else activeSessions.set(sessionKey, Date.now());
        const h = Math.floor(durationMs / 3600000); const m = Math.floor((durationMs % 3600000) / 60000); const s = Math.floor((durationMs % 60000) / 1000);
        activeUsersText += `> 👤 ${member.displayName} — \`${h}s ${m}dk ${s}sn\` dir.\n`;
      });
    }
  });

  let botAfkText = '';
  const afkChannelId = process.env.VOICE_CHANNEL_ID;
  if (afkChannelId) {
    const afkChannel = interaction.guild.channels.cache.get(afkChannelId);
    if (afkChannel && afkChannel.members.has(client.user.id)) {
      const botKey = `${interaction.guild.id}-${client.user.id}-afk`;
      if (!activeSessions.has(botKey)) activeSessions.set(botKey, Date.now());
      const ms = Date.now() - activeSessions.get(botKey);
      const h = Math.floor(ms / 3600000); const m = Math.floor((ms % 3600000) / 60000); const s = Math.floor((ms % 60000) / 1000);
      botAfkText = `\n🤖 **Botun AFK Durumu**\n> 📍 Kanal: ${afkChannel.name}\n> ⏱️ Süre: \`${h}s ${m}dk ${s}sn\` dir.\n`;
    }
  }

  if (!activeUsersText && !botAfkText) return interaction.editReply('💤 Seste kimse yok.');
  const embed = new EmbedBuilder().setColor('#0b0e14').setTitle('🎙️ Anlık Ses Durumu').setDescription(botAfkText + (activeUsersText ? `\n📋 **Sestekiler:**${activeUsersText}` : '')).setFooter({ text: 'DEATHLINE • Ses Takip' });
  await interaction.editReply({ embeds: [embed] });
});

// ==========================================
// SES İSTATİSTİK, AFK VE DİĞER SİSTEMLER
// ==========================================
client.on(Events.VoiceStateUpdate, (oldState, newState) => {
  const member = newState.member;
  if (!member || member.user.bot) return;
  const key = `${newState.guild.id}-${member.id}`;
  
  if (!oldState.channelId && newState.channelId) activeSessions.set(key, Date.now());
  else if (oldState.channelId && !newState.channelId) {
    const joinTime = activeSessions.get(key);
    if (joinTime) {
      const duration = Date.now() - joinTime; activeSessions.delete(key);
      const existing = db.prepare('SELECT totalMs FROM voice_times WHERE userId = ?').get(member.id);
      if (existing) db.prepare('UPDATE voice_times SET totalMs = totalMs + ? WHERE userId = ?').run(duration, member.id);
      else db.prepare('INSERT INTO voice_times (userId, totalMs) VALUES (?, ?)').run(member.id, duration);
    }
  }
});

client.once(Events.ClientReady, readyClient => {
  console.log(`DEATHLINE aktif: ${readyClient.user.tag}`);
  const afkId = process.env.VOICE_CHANNEL_ID;
  if (afkId) {
    const connect = () => {
      const ch = client.channels.cache.get(afkId);
      if (ch && ch.type === ChannelType.GuildVoice) {
        try {
          const conn = joinVoiceChannel({ channelId: ch.id, guildId: ch.guild.id, adapterCreator: ch.guild.voiceAdapterCreator, selfDeaf: true, selfMute: true });
          activeSessions.set(`${ch.guild.id}-${client.user.id}-afk`, Date.now()); // AFK süresini başlat
          conn.on(VoiceConnectionStatus.Disconnected, async () => {
            try { await entersState(conn, VoiceConnectionStatus.Signalling, 5000); } catch { conn.destroy(); setTimeout(connect, 5000); }
          });
        } catch {}
      }
    };
    setTimeout(connect, 4000);
  }
});

client.on(Events.GuildMemberAdd, async member => {
  if (AUTO_ROLE_ID) member.roles.add(AUTO_ROLE_ID).catch(() => {});
  const wcId = process.env.WELCOME_CHANNEL_ID;
  if (wcId) { const wc = member.guild.channels.cache.get(wcId); if (wc) wc.send(`🎉 Hoş geldin ${member}!`).catch(()=>{}); }
  sendLog(member.guild, 'uye-log', '📥 Üye Katıldı', `${member.user.tag}`, '#57F287');
});

client.on(Events.GuildMemberRemove, async member => {
  sendLog(member.guild, 'uye-log', '📤 Üye Ayrıldı', `${member.user.tag}`, '#ED4245');
});

client.on(Events.MessageCreate, async message => {
  if (message.author.bot || !message.guild) return;
  const isAdmin = message.member?.permissions.has(PermissionFlagsBits.Administrator);
  if (!isAdmin) {
    const content = message.content.toLowerCase();
    if (curseWords.some(w => content.includes(w)) || adKeywords.some(k => content.includes(k)) || isExcessiveCaps(message.content)) {
      await message.delete().catch(() => {});
      const warn = await message.channel.send(`❌ ${message.author}, küfür/reklam/caps yasak!`);
      setTimeout(() => warn.delete().catch(()=>{}), 4000); return;
    }
  }
  const norm = message.content.trim().toLocaleLowerCase('tr-TR');
  if (norm === 'sa' || norm === 'selam') message.reply({ content: '👋 Aleykümselam!' }).catch(() => {});
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (interaction.isChatInputCommand() && interaction.commandName === 'partner') {
    const embed = new EmbedBuilder().setColor('#0b0e14').setTitle('🤝 DEATHLINE Partnerlik').setDescription('Sunucumuzla partner olmak için şartlarımız:\n• 500+ Üye\n• Aktif Sohbet\n\nTicket açarak ulaşın!');
    await interaction.reply({ embeds: [embed] });
  }
});

// LOGLAR
client.on(Events.MessageDelete, async (msg) => { if (msg.guild && !msg.author?.bot) sendLog(msg.guild, 'mesaj-log', '🗑️ Mesaj Silindi', `**Kanal:** ${msg.channel}\n**Yazan:** ${msg.author.tag}\n**İçerik:** ${msg.content || 'Yok'}`, '#ED4245'); });
client.on(Events.MessageUpdate, async (oldMsg, newMsg) => { if (newMsg.guild && !newMsg.author?.bot && oldMsg.content !== newMsg.content) sendLog(newMsg.guild, 'mesaj-log', '✏️ Mesaj Düzenlendi', `**Kanal:** ${newMsg.channel}\n**Yazan:** ${newMsg.author.tag}\n**Eski:** ${oldMsg.content}\n**Yeni:** ${newMsg.content}`, '#FEE75C'); });
client.on(Events.ChannelCreate, async (ch) => sendLog(ch.guild, 'kanal-log', '➕ Kanal Oluşturuldu', `${ch.name}`, '#57F287'));
client.on(Events.ChannelDelete, async (ch) => sendLog(ch.guild, 'kanal-log', '➖ Kanal Silindi', `${ch.name}`, '#ED4245'));
client.on(Events.GuildRoleCreate, async (r) => sendLog(r.guild, 'rol-log', '➕ Rol Oluşturuldu', `${r.name}`, '#57F287'));
client.on(Events.GuildRoleDelete, async (r) => sendLog(r.guild, 'rol-log', '➖ Rol Silindi', `${r.name}`, '#ED4245'));
client.on(Events.VoiceStateUpdate, (o, n) => { if (n.member && !n.member.user.bot) { if (!o.channelId && n.channelId) sendLog(n.guild, 'ses-log', '🔊 Ses Giriş', `${n.member.user.tag} -> ${n.channel.name}`, '#57F287'); else if (o.channelId && !n.channelId) sendLog(o.guild, 'ses-log', '🔇 Ses Çıkış', `${n.member.user.tag} <- ${o.channel.name}`, '#ED4245'); else if (o.channelId !== n.channelId) sendLog(n.guild, 'ses-log', '🔄 Ses Değişti', `${n.member.user.tag} -> ${n.channel.name}`, '#FEE75C'); } });
client.on(Events.GuildBanAdd, async (b) => sendLog(b.guild, 'moderasyon-log', '🔨 Yasaklandı', `${b.user.tag}\nSebep: ${b.reason || 'Yok'}`, '#ED4245'));
client.on(Events.GuildBanRemove, async (b) => sendLog(b.guild, 'moderasyon-log', '🔓 Yasak Kaldırıldı', `${b.user.tag}`, '#57F287'));
client.on(Events.InviteCreate, async (i) => sendLog(i.guild, 'davet-log', '🔗 Davet Oluşturuldu', `Kod: ${i.code}\nOluşturan: ${i.inviter.tag}`, '#57F287'));
client.on(Events.InviteDelete, async (i) => sendLog(i.guild, 'davet-log', '🔗 Davet Silindi', `Kod: ${i.code}`, '#ED4245'));
client.on(Events.GuildUpdate, async (o, n) => { if (o.name !== n.name) sendLog(n, 'sunucu-log', '⚙️ Sunucu Adı Değişti', `${o.name} -> ${n.name}`, '#FEE75C'); });

// ANA ETKİLEŞİM YÖNLENDİRİCİSİ
client.on(Events.InteractionCreate, async interaction => {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === 'destek-panel') return await handleSupportPanel(interaction);
      if (interaction.commandName === 'dm-duyuru') return await handleAnnouncement(interaction);
      if (interaction.commandName === 'klan-form-kur') return await handleClanPanel(interaction);
      if (interaction.commandName === 'yardim') return await handleYardimCommand(interaction);
      if (interaction.commandName === 'sil') return await handleSilCommand(interaction);
      if (interaction.commandName === 'nuke') return await handleNukeCommand(interaction);
      if (interaction.commandName === 'mute') return await handleMuteCommand(interaction);
      if (interaction.commandName === 'ban') return await handleBanCommand(interaction);
      if (interaction.commandName === 'çekiliş') return await handleCekilisCommand(interaction);
    }
    if (interaction.isStringSelectMenu() && interaction.customId === 'support:category') return await handleSupportSelection(interaction);
    if (interaction.isModalSubmit() && interaction.customId.startsWith('support:form:')) return await handleSupportForm(interaction);
    if (interaction.isButton()) {
      if (interaction.customId.startsWith('support:close_request:')) return await handleCloseTicketRequest(interaction);
      if (interaction.customId === 'clan:apply') return await handleClanApply(interaction);
      if (interaction.customId.startsWith('clan:approve:') || interaction.customId.startsWith('clan:reject:')) return await handleClanDecision(interaction);
    }
    if (interaction.isModalSubmit()) {
      if (interaction.customId.startsWith('support:close_modal:')) return await handleCloseTicketSubmit(interaction);
      if (interaction.customId === 'clan:application') return await handleClanApplication(interaction);
    }
  } catch (error) {
    console.error('Hata:', error);
    await safeReply(interaction, '⚠️ Bir sorun oluştu.');
  }
});

client.login(token);