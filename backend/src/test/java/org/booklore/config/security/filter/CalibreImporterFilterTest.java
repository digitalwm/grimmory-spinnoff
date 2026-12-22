package org.booklore.config.security.filter;

import jakarta.servlet.FilterChain;
import org.booklore.mapper.custom.BookLoreUserTransformer;
import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.dto.request.MetadataRefreshRequest;
import org.booklore.model.dto.request.TaskCreateRequest;
import org.booklore.model.entity.BookLoreUserEntity;
import org.booklore.model.entity.UserPermissionsEntity;
import org.booklore.model.enums.ProvisioningMethod;
import org.booklore.model.enums.TaskType;
import org.booklore.repository.UserRepository;
import org.booklore.service.user.DefaultSettingInitializer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.context.SecurityContextHolder;

import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Optional;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class CalibreImporterFilterTest {
    private final UserRepository users = mock(UserRepository.class);
    private final BookLoreUserTransformer transformer = mock(BookLoreUserTransformer.class);
    private final DefaultSettingInitializer defaults = mock(DefaultSettingInitializer.class);
    private final CalibreImporterFilter filter = new CalibreImporterFilter("192.0.2.5", users, transformer, defaults);
    private final String key = "a".repeat(64);

    @AfterEach void clear() { SecurityContextHolder.clearContext(); }

    @Test void onlyImporterOperationsAreAllowed() {
        assertTrue(CalibreImporterFilter.allowed("GET", "/api/v1/app/books"));
        assertTrue(CalibreImporterFilter.allowed("GET", "/api/v1/books/12"));
        assertTrue(CalibreImporterFilter.allowed("DELETE", "/api/v1/books"));
        assertTrue(CalibreImporterFilter.allowed("PUT", "/api/v1/books/12/metadata"));
        assertTrue(CalibreImporterFilter.allowed("POST", "/api/v1/tasks/start"));
        assertFalse(CalibreImporterFilter.allowed("GET", "/api/v1/books/12/download"));
        assertFalse(CalibreImporterFilter.allowed("PUT", "/api/v1/settings"));
        assertFalse(CalibreImporterFilter.allowed("GET", "/api/v1/users"));
    }

    @Test void tasksMustOnlyRefreshSelectedBooks() {
        var options = MetadataRefreshRequest.builder().refreshType(MetadataRefreshRequest.RefreshType.BOOKS).build();
        var task = TaskCreateRequest.builder().taskType(TaskType.REFRESH_METADATA_MANUAL).options(options).build();
        assertFalse(CalibreImporterFilter.allowedTask(task));
        options.setBookIds(Set.of(1L, 2L));
        assertTrue(CalibreImporterFilter.allowedTask(task));
        options.setRefreshType(MetadataRefreshRequest.RefreshType.LIBRARY);
        assertFalse(CalibreImporterFilter.allowedTask(task));
        task.setTaskType(null);
        assertFalse(CalibreImporterFilter.allowedTask(task));
    }

    private MockHttpServletRequest request(String secret) {
        var request = new MockHttpServletRequest("GET", "/api/v1/app/books");
        request.setRemoteAddr("192.0.2.5");
        request.addHeader("Authorization", "Calibre " + secret);
        return request;
    }

    @Test void deniesOtherPeersAndProxiesBeforeAccountLookup() throws Exception {
        var other = request(key);
        other.setRemoteAddr("192.0.2.6");
        var forwarded = request(key);
        forwarded.addHeader("X-Forwarded-For", "192.0.2.5");
        for (var req : new MockHttpServletRequest[]{other, forwarded, request("invalid")}) {
            var response = new MockHttpServletResponse();
            var chain = mock(FilterChain.class);
            filter.doFilter(req, response, chain);
            assertEquals(403, response.getStatus());
            verifyNoInteractions(users, chain);
        }
    }

    @Test void requiresCorrectVerifierAndNonAdminIdentity() throws Exception {
        var verifier = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(key.getBytes()));
        var account = BookLoreUserEntity.builder().id(4L).username("calibre-importer")
                .passwordHash("!calibre:" + verifier).provisioningMethod(ProvisioningMethod.REMOTE)
                .permissions(new UserPermissionsEntity()).build();
        when(users.findByUsername("calibre-importer")).thenReturn(Optional.of(account));
        when(users.findByIdWithDetails(4L)).thenReturn(Optional.of(account));
        var principal = new BookLoreUser();
        principal.setId(4L);
        when(transformer.toDTO(account)).thenReturn(principal);
        for (boolean admin : new boolean[]{true, false}) {
            account.getPermissions().setPermissionAdmin(admin);
            var response = new MockHttpServletResponse();
            var chain = mock(FilterChain.class);
            filter.doFilter(request(admin ? key : "b".repeat(64)), response, chain);
            assertEquals(401, response.getStatus());
            verifyNoInteractions(chain);
        }
        var chain = mock(FilterChain.class);
        var req = request(key);
        var response = new MockHttpServletResponse();
        filter.doFilter(req, response, chain);
        var order = inOrder(defaults, chain);
        order.verify(defaults).ensureDefaultSettings(principal);
        order.verify(chain).doFilter(req, response);
        assertSame(principal, SecurityContextHolder.getContext().getAuthentication().getPrincipal());
    }
}
