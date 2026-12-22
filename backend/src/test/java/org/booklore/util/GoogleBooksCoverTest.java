package org.booklore.util;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class GoogleBooksCoverTest {
    private static final String GOOGLE = "https://books.google.com/books/content";

    @Test
    void useStandardThumbnailForCachedFullSizeGoogleBooksUrl() {
        assertEquals(GOOGLE + "?id=test&zoom=1&source=gbs_api",
                GoogleBooksCover.useThumbnailForLegacyUrl(GOOGLE + "?id=test&zoom=0&source=gbs_api"));
    }

    @Test
    void preserveExplicitSizeOtherProviderAndAbsentCover() {
        String advertised = GOOGLE + "?id=test&zoom=5";
        String external = "https://example.com/books/content?id=test&zoom=0";
        assertEquals(advertised, GoogleBooksCover.useThumbnailForLegacyUrl(advertised));
        assertEquals(external, GoogleBooksCover.useThumbnailForLegacyUrl(external));
        assertNull(GoogleBooksCover.useThumbnailForLegacyUrl(null));
        assertFalse(GoogleBooksCover.isMissingImage(GOOGLE, new byte[] {1, 2, 3}));
    }
}
