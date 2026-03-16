'use strict';

const QRCode = require('qrcode');

async function generate(url) {
  const dataUrl = await QRCode.toDataURL(url, {
    width: 280,
    margin: 2,
    color: { dark: '#003087', light: '#FFFFFF' },
  });
  return dataUrl;
}

module.exports = { generate };
