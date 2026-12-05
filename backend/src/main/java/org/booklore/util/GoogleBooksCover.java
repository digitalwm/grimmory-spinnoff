package org.booklore.util;

import java.net.URI;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.regex.Pattern;

/** Compatibility for Google Books URLs previously rewritten to request a full-size cover. */
public final class GoogleBooksCover {
    private static final Pattern FULL_SIZE = Pattern.compile("([?&])zoom=0(?=&|#|$)");
    // Google Books can answer with HTTP 200 and this PNG rather than a real cover.
    private static final byte[] MISSING_IMAGE = HexFormat.of().parseHex(
            "3efa8c43e5b4348f303a528c81adf435f0111ea752fe9f0f6241478b60987fa6");

    private GoogleBooksCover() {
    }

    public static String useThumbnailForLegacyUrl(String url) {
        if (!isBooksCoverUrl(url)) return url;
        return FULL_SIZE.matcher(url).replaceFirst("$1zoom=1");
    }

    public static boolean isMissingImage(String url, byte[] bytes) {
        if (bytes == null || !isBooksCoverUrl(url)) return false;
        try {
            return MessageDigest.isEqual(MISSING_IMAGE, MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 must be available", e);
        }
    }

    private static boolean isBooksCoverUrl(String url) {
        if (url == null || url.isBlank()) return false;
        try {
            URI uri = URI.create(url);
            String scheme = uri.getScheme();
            return ("https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme))
                    && "books.google.com".equalsIgnoreCase(uri.getHost())
                    && "/books/content".equals(uri.getPath());
        } catch (IllegalArgumentException e) {
            return false;
        }
    }
}
