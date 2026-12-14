require('dotenv').config();

const { REST, Routes, SlashCommandBuilder, ChannelType, PermissionFlagsBits } = require('discord.js');

if (!process.env.DISCORD_TOKEN || !process.env.CLIENT_ID) {
  throw new Error('DISCORD_TOKEN ve CLIENT_ID .env dosyasında tanımlanmalıdır.');
}

const commands = [
  // Destek & Panel Komutları
  new SlashCommandBuilder()
    .setName('destek-panel')
    .setDescription('Belirtilen kanala destek panelini gönderir.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addChannelOption(option => option
      .setName('kanal')
      .setDescription('Destek panelinin paylaşılacağı metin kanalı')
      .addChannelTypes(ChannelType.GuildText)
      .setRequired(true)),
  new SlashCommandBuilder()
    .setName('dm-duyuru')
    .setDescription('Tüm sunucu üyelerine 100erli gruplar halinde otomatik DM duyurusu gönderir.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption(option => option
      .setName('mesaj')
      .setDescription('Üyelere iletilecek duyuru metni')
      .setMaxLength(1800)
      .setRequired(true)),
  new SlashCommandBuilder()
    .setName('klan-form-kur')
    .setDescription('Belirtilen kanala klan başvuru panelini gönderir.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addChannelOption(option => option
      .setName('kanal')
      .setDescription('Başvuru panelinin paylaşılacağı metin kanalı')
      .addChannelTypes(ChannelType.GuildText)
      .setRequired(true)),
  new SlashCommandBuilder()
    .setName('partner')
    .setDescription('Partnerlik metnini gönderir.'),

  // Moderasyon Komutları
  new SlashCommandBuilder()
    .setName('yardim')
    .setDescription('Bot komutlarını ve kullanım kılavuzunu görüntüler.'),
  new SlashCommandBuilder()
    .setName('sil')
    .setDescription('Belirtilen sayıda mesajı kanaldan temizler.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addIntegerOption(option => option
      .setName('sayi')
      .setDescription('Silinecek mesaj sayısı (1-100 arası)')
      .setMinValue(1)
      .setMaxValue(100)
      .setRequired(true)),
  new SlashCommandBuilder()
    .setName('nuke')
    .setDescription('Bulunduğunuz kanalı tamamen sıfırlar ve yeniden oluşturur.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),
  new SlashCommandBuilder()
    .setName('mute')
    .setDescription('Bir kullanıcıyı belirtilen süre kadar susturur.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption(option => option
      .setName('kullanici')
      .setDescription('Susturulacak kullanıcı')
      .setRequired(true))
    .addStringOption(option => option
      .setName('sure')
      .setDescription('Süre (Örn: 30s, 10m, 2h, 1d)')
      .setRequired(true)),
  new SlashCommandBuilder()
    .setName('ban')
    .setDescription('Bir kullanıcıyı sunucudan yasaklar.')
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .addUserOption(option => option
      .setName('kullanici')
      .setDescription('Yasaklanacak kullanıcı')
      .setRequired(true))
    .addStringOption(option => option
      .setName('sebep')
      .setDescription('Yasaklama sebebi')
      .setRequired(false)),
  new SlashCommandBuilder()
    .setName('çekiliş')
    .setDescription('Sunucuda ödüllü bir çekiliş başlatır.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption(option => option
      .setName('odul')
      .setDescription('Çekiliş ödülü nedir?')
      .setRequired(true))
    .addIntegerOption(option => option
      .setName('kazanan_sayisi')
      .setDescription('Kaç kişi kazanacak?')
      .setMinValue(1)
      .setRequired(true))
    .addStringOption(option => option
      .setName('sure')
      .setDescription('Çekiliş süresi (Örn: 30s, 10m, 1h, 1d)')
      .setRequired(true)),
  new SlashCommandBuilder()
    .setName('ses-istatistik')
    .setDescription('Bir kullanıcının ses kanallarında ne kadar süre kaldığını gösterir.')
    .addUserOption(option => option
      .setName('kullanıcı')
      .setDescription('İstatistiklerine bakılacak kullanıcı (boş bırakırsan seni gösterir)')
      .setRequired(false))
].map(command => command.toJSON());

const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);

(async () => {
  try {
    const route = Routes.applicationCommands(process.env.CLIENT_ID);

    console.log('🔄 Slash komutları kaydediliyor...');
    await rest.put(route, { body: commands });
    console.log(`✅ ${commands.length} slash komutu başarıyla global olarak kaydedildi.`);
  } catch (error) {
    console.error('❌ Komutlar kaydedilemedi:', error);
  }
})();