#define _WIN32_WINNT 0x0602
#include <windows.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <wchar.h>
#include <fcntl.h>
#include <io.h>

static LONG WINAPI crash(EXCEPTION_POINTERS *info) {
    // Avoid invoking an interactive OS crash reporter in this experiment.
    TerminateProcess(GetCurrentProcess(), info->ExceptionRecord->ExceptionCode);
    return EXCEPTION_EXECUTE_HANDLER;
}

int main(void) {
    SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX);
    SetUnhandledExceptionFilter(crash);
    _setmode(_fileno(stdout), _O_BINARY);
    setbuf(stdout, NULL);
    char request[160], token[33], op[20], expected[160];
    unsigned epoch, gain, step;
    if (!fgets(request, sizeof request, stdin) ||
        sscanf(request, "N1 desk %32[0-9a-f] %9u %19[a-z] %3u %3u",
               token, &epoch, op, &gain, &step) != 5 ||
        strlen(token) != 32 || !epoch || gain > 100 || step > 100) return 2;
    snprintf(expected, sizeof expected, "N1 desk %s %u %s %u %u 48000 2 s16le frame0\n",
             token, epoch, op, gain, step);
    int scan = !strcmp(op,"scan") || !strcmp(op,"scancrash") || !strcmp(op,"scanhang");
    int audio = !strcmp(op,"render") || !strcmp(op,"rendercrash") || !strcmp(op,"renderhang");
    if (strcmp(request,expected) || (!scan && !audio && strcmp(op,"editor"))) return 2;
    printf("N1 worker %lu %s", GetCurrentProcessId(), request+8);
    char ack[64];
    snprintf(ack, sizeof ack, "go %s %u\n", token, epoch);
    if (!fgets(request,sizeof request,stdin) || strcmp(request,ack)) return 2;

    // Only the sibling test DLL and system dependencies are eligible.
    wchar_t path[MAX_PATH];
    DWORD length = GetModuleFileNameW(NULL, path, MAX_PATH);
    if (!length || length >= MAX_PATH) return 4;
    wchar_t *name = wcsrchr(path, L'\\');
    if (!name || (name - path) + 1 + sizeof(L"square.dll") / sizeof(wchar_t) > MAX_PATH) return 4;
    wcscpy(name + 1, L"square.dll");
    HMODULE lib = LoadLibraryExW(path, NULL, LOAD_LIBRARY_SEARCH_SYSTEM32);
    if (!lib) return GetLastError() == ERROR_MOD_NOT_FOUND ? 3 : 4;
    const char *(*describe)(void) = (void *)GetProcAddress(lib,"describe");
    int (*editor)(int) = (void *)GetProcAddress(lib,"editor");
    void (*render)(int16_t *,int,int) = (void *)GetProcAddress(lib,"render");
    void (*fault)(int) = (void *)GetProcAddress(lib,"fault");
    if (!describe || !editor || !render || !fault) return 4;
    if (strstr(op,"crash") || strstr(op,"hang")) fault(strstr(op,"hang") != NULL);
    if (scan) puts(describe());
    else if (audio) {
        int16_t pcm[9600];
        render(pcm,gain,step);
        if (fwrite(pcm,sizeof pcm,1,stdout) != 1) return 5;
    } else printf("%d\n",editor(gain));
    FreeLibrary(lib);
    return 0;
}
