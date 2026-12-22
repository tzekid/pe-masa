#include <curl/curl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
static int cmp(const void *p, const void *q) {
    double a = *(const double *)p, b = *(const double *)q;
    return (a > b) - (a < b);
}
static double mono(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return 1e6 * t.tv_sec + t.tv_nsec / 1000.;
}
static size_t count(char *data, size_t sz, size_t n, void *arg) {
    (void)data;
    *(size_t *)arg += sz * n;
    return sz * n;
}
static long cpu(int pid) {
    char name[96], line[8192];
    snprintf(name, sizeof name, "/proc/%d/stat", pid);
    FILE *f = fopen(name, "r");
    if (!f || !fgets(line, sizeof line, f))
        exit(2);
    fclose(f);
    char *s = strtok(line, " ");
    for (int i = 1; i < 14; i++)
        s = strtok(NULL, " ");
    long u = strtol(s, NULL, 10);
    return u + strtol(strtok(NULL, " "), NULL, 10);
}
int main(int argc, char **argv) {
    if (argc != 4)
        return 2;
    int pid = atoi(argv[1]);
    CURL *curl = curl_easy_init();
    if (!curl)
        return 1;
    curl_easy_setopt(curl, CURLOPT_NOPROXY, "*");
    struct curl_slist *h = NULL;
    const char *headers[] = {"Cookie: __Host-pe-masa=local-synthetic", "Host: home.example.org",
                             "Origin: https://home.example.org", "Content-Type: application/json", NULL};
    for (int i = 0; headers[i]; i++)
        h = curl_slist_append(h, headers[i]);
    curl_easy_setopt(curl, CURLOPT_HTTPHEADER, h);
    curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, count);
    curl_easy_setopt(curl, CURLOPT_TCP_NODELAY, 1L);
    curl_easy_setopt(curl, CURLOPT_TIMEOUT, 4L);
    struct Round {
        const char *path;
        int n;
    };
    struct Round cases[] = {{"/api/state", 2000}, {"/", 1200}, {"/home.js", 500}, {"/api/change", 120}};
    for (int j = 0; j < 4; j++) {
        const char *path = cases[j].path;
        int n = cases[j].n;
        char url[128];
        snprintf(url, sizeof url, "http://127.0.0.1:%s%s", argv[2], path);
        curl_easy_setopt(curl, CURLOPT_URL, url);
        long ticks = 0;
        double t[2048], sum = 0;
        size_t bytes = 0;
        for (int i = -20; i < n; i++) {
            char body[256];
            if (j == 3) {
                snprintf(body, sizeof body,
                         "{\"actor\":0,\"revision\":%d,\"action\":\"stock\",\"id\":\"eggs\",\"stock\":{"
                         "\"held\":%d,\"bought\":0,\"assumed\":false}}",
                         20 + i, i & 1);
                curl_easy_setopt(curl, CURLOPT_POSTFIELDS, body);
            }
            if (!i)
                ticks = cpu(pid);
            bytes = 0;
            curl_easy_setopt(curl, CURLOPT_WRITEDATA, &bytes);
            double start = mono();
            CURLcode c = curl_easy_perform(curl);
            double us = mono() - start;
            long code = 0;
            curl_easy_getinfo(curl, CURLINFO_RESPONSE_CODE, &code);
            if (c || code != 200 || bytes < 20) {
                fprintf(stderr, "failed %s %d: %ld, %d\n", path, i, code, c);
                return 1;
            }
            if (i >= 0) {
                t[i] = us;
                sum += us;
            }
        }
        long delta = cpu(pid) - ticks;
        qsort(t, n, sizeof(*t), cmp);
        printf("%s %s n=%d bytes=%zu median=%.1f p95=%.1f mean=%.1f cpu=%.1f us\n", argv[3], path, n, bytes,
               t[n / 2], t[n * 95 / 100], sum / n, delta * 1e6 / sysconf(_SC_CLK_TCK) / n);
    }
    curl_easy_cleanup(curl);
    curl_slist_free_all(h);
    return 0;
}
