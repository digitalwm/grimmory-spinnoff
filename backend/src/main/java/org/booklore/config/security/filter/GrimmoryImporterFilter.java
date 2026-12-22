package org.booklore.config.security.filter;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.booklore.config.security.userdetails.UserAuthenticationDetails;
import org.booklore.mapper.custom.BookLoreUserTransformer;
import org.booklore.model.dto.request.MetadataRefreshRequest;
import org.booklore.model.dto.request.TaskCreateRequest;
import org.booklore.model.enums.ProvisioningMethod;
import org.booklore.model.enums.TaskType;
import org.booklore.repository.UserRepository;
import org.booklore.service.user.DefaultSettingInitializer;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.preauth.PreAuthenticatedAuthenticationToken;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.regex.Pattern;

/** Direct importer requests only. No password, JWT, refresh token or browser session. */
@RequiredArgsConstructor
public final class GrimmoryImporterFilter extends OncePerRequestFilter {
    private static final String SCHEME = "GrimmoryImporter ";
    private static final String ACCOUNT = "grimmory-importer";
    private static final Pattern KEY = Pattern.compile("[0-9a-f]{64}");
    private final String peer;
    private final UserRepository users;
    private final BookLoreUserTransformer transformer;
    private final DefaultSettingInitializer defaults;

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String header = request.getHeader("Authorization");
        if (header == null || !header.startsWith(SCHEME)) {
            chain.doFilter(request, response);
            return;
        }
        String key = header.substring(SCHEME.length());
        if (peer.isBlank() || !peer.equals(request.getRemoteAddr()) || !KEY.matcher(key).matches()
                || request.getHeader("Forwarded") != null || request.getHeader("X-Forwarded-For") != null
                || !allowed(request.getMethod(), request.getRequestURI())) {
            response.setStatus(HttpServletResponse.SC_FORBIDDEN);
            return;
        }
        var user = users.findByUsername(ACCOUNT).flatMap(u -> users.findByIdWithDetails(u.getId()))
                .filter(u -> ACCOUNT.equals(u.getUsername()) && u.getProvisioningMethod() == ProvisioningMethod.REMOTE)
                .filter(u -> u.getOidcSubject() == null && !u.getPermissions().isPermissionAdmin())
                .filter(u -> MessageDigest.isEqual(verifier(key), u.getPasswordHash().getBytes(StandardCharsets.US_ASCII)));
        if (user.isEmpty()) {
            response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
            return;
        }
        var principal = transformer.toDTO(user.get());
        // A first request may be a read-only list operation. Initialize outside its transaction.
        defaults.ensureDefaultSettings(principal);
        var auth = new PreAuthenticatedAuthenticationToken(principal, null, java.util.List.of());
        auth.setDetails(new UserAuthenticationDetails(request, principal.getId()));
        SecurityContextHolder.getContext().setAuthentication(auth);
        chain.doFilter(request, response);
    }

    private static byte[] verifier(String key) {
        try {
            var digest = MessageDigest.getInstance("SHA-256").digest(key.getBytes(StandardCharsets.US_ASCII));
            return ("!importer:" + HexFormat.of().formatHex(digest)).getBytes(StandardCharsets.US_ASCII);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    static boolean allowed(String method, String path) {
        return switch (method) {
            case "GET" -> path.equals("/api/v1/app/books") || path.matches("/api/v1/books/[1-9][0-9]*");
            case "PUT" -> path.matches("/api/v1/books/[1-9][0-9]*/metadata");
            case "DELETE" -> path.equals("/api/v1/books");
            case "POST" -> path.equals("/api/v1/tasks/start");
            default -> false;
        };
    }

    // Only the existing importer refresh operation may use the task manager.
    public static boolean allowedTask(TaskCreateRequest task) {
        return task.getTaskType() == TaskType.REFRESH_METADATA_MANUAL
                && task.getTaskId() == null && !task.isTriggeredByCron()
                && task.getOptions() instanceof MetadataRefreshRequest options
                && options.getRefreshType() == MetadataRefreshRequest.RefreshType.BOOKS
                && options.getLibraryId() == null && options.getRefreshOptions() == null
                && options.getBookIds() != null && !options.getBookIds().isEmpty()
                && options.getBookIds().stream().allMatch(id -> id != null && id > 0);
    }
}
