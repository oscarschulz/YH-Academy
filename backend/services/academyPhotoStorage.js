
'use strict';

const { randomBytes } = require('node:crypto');

const IMAGE_EXTENSIONS = Object.freeze({
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/avif': 'avif'
});
const PHOTO_FILENAME = /^yhu-photo-[a-f0-9]{48}\.(?:jpg|png|webp|gif|avif)$/;

function createAcademyPhotoStorage({ client, bucketName = '' }) {
    const name = String(bucketName).trim();
    const fail = (message, statusCode = 503) => Object.assign(new Error(message), { statusCode });
    const objectKey = (purpose, fileName) => {
        if (!['feed', 'profile'].includes(purpose) || !PHOTO_FILENAME.test(fileName)) throw fail('Invalid photo reference.', 400);
        return 'academy/' + purpose + '/' + fileName;
    };
    const bucket = () => {
        if (!name) throw fail('Photo storage is not configured.');
        return client.storage.from(name);
    };

    return {
        enabled: Boolean(name),
        isPhotoFilename: (fileName) => PHOTO_FILENAME.test(fileName),
        async save(purpose, buffer, mimeType) {
            const extension = IMAGE_EXTENSIONS[mimeType];
            if (!Object.hasOwn(IMAGE_EXTENSIONS, mimeType) || !Buffer.isBuffer(buffer) || !buffer.length) throw fail('Unsupported image file.', 400);
            const fileName = 'yhu-photo-' + randomBytes(24).toString('hex') + '.' + extension;
            const { error } = await bucket().upload(objectKey(purpose, fileName), buffer, {
                contentType: mimeType, cacheControl: '600', upsert: false
            });
            if (error) throw fail('Photo upload storage is temporarily unavailable.');
            return fileName;
        },
        async size(purpose, fileName) {
            const { data, error } = await bucket().info(objectKey(purpose, fileName));
            if (error) {
                if (Number(error.statusCode || error.status) === 404) return null;
                throw fail('Could not verify stored photo.');
            }
            return Number.isSafeInteger(data?.size) ? data.size : null;
        },
        async signedRead(purpose, fileName) {
            const { data, error } = await bucket().createSignedUrl(objectKey(purpose, fileName), 120);
            if (error) {
                if (Number(error.statusCode || error.status) === 404) return null;
                throw fail('Photo storage is temporarily unavailable.');
            }
            return data?.signedUrl || null;
        }
    };
}

module.exports = { createAcademyPhotoStorage };
