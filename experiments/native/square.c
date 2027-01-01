#include <windows.h>
#include <stdint.h>
#include <stdlib.h>

// Private fixture ABI. Two half-blocks, hard step at the automation point.
__declspec(dllexport) const char *describe(void) {
    return "LabABI1 TogetherLab Square 1 x64 in0 out2 gain0-100 step editor offline";
}

__declspec(dllexport) int editor(int gain) {
    HWND field = CreateWindowW(L"EDIT", L"", WS_POPUP | ES_NUMBER,
                               0, 0, 80, 24, NULL, NULL, NULL, NULL);
    if (!field) return -1;
    wchar_t text[8];
    _itow(gain, text, 10);
    int ok = SetWindowTextW(field, text) && GetWindowTextW(field, text, 8);
    DestroyWindow(field);
    return ok ? _wtoi(text) : -1;
}

__declspec(dllexport) void render(int16_t *pcm, int gain, int step) {
    for (int i = 0; i < 4800; ++i) {
        int value = (i < 2400 ? gain : step) * (i % 120 < 60 ? 200 : -200);
        pcm[2*i] = (int16_t)value;
        pcm[2*i+1] = (int16_t)(value / 2);
    }
}

__declspec(dllexport) void fault(int hang) {
    if (hang) Sleep(INFINITE);
    RaiseException(0xE0420042, EXCEPTION_NONCONTINUABLE, 0, NULL);
}
