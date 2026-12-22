// A stack-only owner for the spawn actions, process group and private files.
// This translation unit needs no exceptions, RTTI, heap allocation or C++ runtime.
#include <cerrno>
#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <ctime>
#include <fcntl.h>
#include <spawn.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>

namespace {
struct Command final {
    posix_spawn_file_actions_t files{};
    posix_spawnattr_t attr{};
    const bool ready = posix_spawn_file_actions_init(&files) == 0;
    const bool configured = posix_spawnattr_init(&attr) == 0;
    pid_t pid = -1;
    Command() = default;
    Command(const Command &) = delete;
    Command &operator=(const Command &) = delete;
    ~Command() {
        if (pid > 0) {
            kill(-pid, SIGKILL);
            while (waitpid(pid, nullptr, 0) < 0 && errno == EINTR) {
            }
        }
        if (ready)
            posix_spawn_file_actions_destroy(&files);
        if (configured)
            posix_spawnattr_destroy(&attr);
    }
    bool run(const char *const *args, const char *const *env, const char *cwd, int seconds) {
        if (!ready || !configured)
            return false;
        sigset_t empty;
        sigemptyset(&empty);
        if (posix_spawnattr_setsigmask(&attr, &empty) || posix_spawnattr_setpgroup(&attr, 0) ||
            posix_spawnattr_setflags(&attr, POSIX_SPAWN_SETSIGMASK | POSIX_SPAWN_SETPGROUP))
            return false;
#ifdef __APPLE__
        if (cwd && posix_spawn_file_actions_addchdir(&files, cwd))
            return false;
#else
        if (cwd && posix_spawn_file_actions_addchdir_np(&files, cwd))
            return false;
#endif
        if (posix_spawn_file_actions_addopen(&files, 0, cwd ? "prompt" : "/dev/null", O_RDONLY, 0) ||
            posix_spawn_file_actions_addopen(&files, 1, "/dev/null", O_WRONLY, 0) ||
            posix_spawn_file_actions_adddup2(&files, 1, 2))
            return false;
        pid_t child;
        if (posix_spawn(&child, args[0], &files, &attr, const_cast<char *const *>(args),
                        const_cast<char *const *>(env)))
            return false;
        pid = child;
        for (int i = 0; i < seconds * 10; i++) {
            int status = 0;
            pid_t done = waitpid(pid, &status, WNOHANG);
            if (done == pid) {
                pid = -1;
                return WIFEXITED(status) && WEXITSTATUS(status) == 0;
            }
            if (done < 0 && errno != EINTR) {
                if (errno == ECHILD)
                    pid = -1;
                return false;
            }
            usleep(100000);
        }
        return false;
    }
};
struct Scratch final {
    char dir[64] = "/tmp/pe-list-XXXXXX";
    const bool created = mkdtemp(dir) != nullptr;
    const int fd = created ? open(dir, O_RDONLY | O_DIRECTORY | O_CLOEXEC) : -1;
    Scratch() = default;
    Scratch(const Scratch &) = delete;
    Scratch &operator=(const Scratch &) = delete;
    ~Scratch() {
        if (fd >= 0) {
            unlinkat(fd, "schema.json", 0);
            unlinkat(fd, "result.json", 0);
            unlinkat(fd, "prompt", 0);
            close(fd);
        }
        if (created)
            rmdir(dir);
    }
    bool writeText(const char *name, const char *text) const {
        int file = openat(fd, name, O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC, 0600);
        if (file < 0)
            return false;
        size_t remaining = std::strlen(text);
        while (remaining) {
            ssize_t n = write(file, text, remaining);
            if (n < 0 && errno == EINTR)
                continue;
            if (n <= 0)
                break;
            text += n;
            remaining -= static_cast<size_t>(n);
        }
        return close(file) == 0 && !remaining;
    }
};
} // namespace
extern "C" bool run_matcher(const char *const *args, const char *const *env, const char *schema,
                            const char *input, char *output, size_t capacity) {
    Scratch tmp;
    Command cmd;
    if (tmp.fd < 0 || !tmp.writeText("schema.json", schema) || !tmp.writeText("prompt", input) ||
        !cmd.run(args, env, tmp.dir, 90))
        return false;
    int file = openat(tmp.fd, "result.json", O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK);
    if (file < 0)
        return false;
    struct stat s{};
    bool ok = fstat(file, &s) == 0 && S_ISREG(s.st_mode) && s.st_size > 0 &&
              static_cast<size_t>(s.st_size) < capacity;
    size_t pos = 0;
    while (ok && pos < static_cast<size_t>(s.st_size)) {
        ssize_t n = read(file, output + pos, static_cast<size_t>(s.st_size) - pos);
        if (n < 0 && errno == EINTR)
            continue;
        if (n <= 0) {
            ok = false;
            break;
        }
        pos += static_cast<size_t>(n);
    }
    close(file);
    if (ok) {
        output[s.st_size] = 0;
        ok = std::strlen(output) == static_cast<size_t>(s.st_size);
    }
    return ok;
}
extern "C" bool run_handoff(const char *const *args, const char *const *env, int seconds) {
    return Command{}.run(args, env, nullptr, seconds);
}
