#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>
#include "rkdeveloptool/RKBoot.h"

extern UINT CRC_32(PBYTE pData, UINT ulSize);

static std::vector<BYTE> readFile(const char* path) {
    FILE* f = fopen(path, "rb");
    if (!f) { perror(path); exit(1); }
    fseek(f, 0, SEEK_END);
    long sz = ftell(f);
    fseek(f, 0, SEEK_SET);
    std::vector<BYTE> buf(sz);
    if (fread(buf.data(), 1, sz, f) != (size_t)sz) { perror("fread"); exit(1); }
    fclose(f);
    return buf;
}

static void setWName(WCHAR dst[20], const char* name) {
    memset(dst, 0, 20 * sizeof(WCHAR));
    for (int i = 0; i < 19 && name[i]; ++i) dst[i] = (WCHAR)(unsigned char)name[i];
}

int main(int argc, char** argv) {
    if (argc != 4) {
        fprintf(stderr, "usage: pack_loader <rk3566_ddr.bin> <rk356x_usbplug_v1.17.bin> <out_loader.bin>\n");
        return 1;
    }
    auto ddr = readFile(argv[1]);
    auto plug = readFile(argv[2]);

    // Verify and patch the two 32 MiB read-limit branches in rk356x_usbplug_v1.17.bin to AArch64 NOP (0xd503201f)
    auto verifyAndNop = [&](size_t off, uint32_t expected) {
        if (off + 4 > plug.size()) {
            fprintf(stderr, "Offset 0x%zx out of range\n", off);
            exit(1);
        }
        uint32_t cur = 0;
        memcpy(&cur, plug.data() + off, 4);
        if (cur != expected) {
            fprintf(stderr, "Mismatch at 0x%zx: got 0x%08x expected 0x%08x\n", off, cur, expected);
            exit(1);
        }
        uint32_t nop = 0xd503201f;
        memcpy(plug.data() + off, &nop, 4);
    };
    verifyAndNop(0xa0a4, 0x54000242);
    verifyAndNop(0xa1a4, 0x54000b82);

    STRUCT_RKBOOT_HEAD head{};
    head.uiTag = 0x2052444C; // "LDR "
    head.usSize = sizeof(STRUCT_RKBOOT_HEAD);
    head.dwVersion = 0x01000000;
    head.dwMergeVersion = 0x01000000;
    head.stReleaseTime = {2026, 12, 12, 0, 0, 0};
    head.emSupportChip = (ENUM_RKDEVICE_TYPE)0x33353638; // RK3568/RK3566
    head.uc471EntryCount = 1;
    head.dw471EntryOffset = sizeof(STRUCT_RKBOOT_HEAD);
    head.uc471EntrySize = sizeof(STRUCT_RKBOOT_ENTRY);
    head.uc472EntryCount = 1;
    head.dw472EntryOffset = head.dw471EntryOffset + sizeof(STRUCT_RKBOOT_ENTRY);
    head.uc472EntrySize = sizeof(STRUCT_RKBOOT_ENTRY);
    head.ucLoaderEntryCount = 0;
    head.dwLoaderEntryOffset = head.dw472EntryOffset + sizeof(STRUCT_RKBOOT_ENTRY);
    head.ucLoaderEntrySize = sizeof(STRUCT_RKBOOT_ENTRY);
    head.ucSignFlag = 0;
    head.ucRc4Flag = 1; // Disable RC4

    DWORD dataOff = head.dwLoaderEntryOffset;
    STRUCT_RKBOOT_ENTRY e471{};
    e471.ucSize = sizeof(STRUCT_RKBOOT_ENTRY);
    e471.emType = ENTRY471;
    setWName(e471.szName, "rk3566_ddr.bin");
    e471.dwDataOffset = dataOff;
    e471.dwDataSize = (DWORD)ddr.size();
    e471.dwDataDelay = 0;

    STRUCT_RKBOOT_ENTRY e472{};
    e472.ucSize = sizeof(STRUCT_RKBOOT_ENTRY);
    e472.emType = ENTRY472;
    setWName(e472.szName, "rk356x_usbplug.bin");
    e472.dwDataOffset = dataOff + (DWORD)ddr.size();
    e472.dwDataSize = (DWORD)plug.size();
    e472.dwDataDelay = 0;

    std::vector<BYTE> out;
    auto append = [&](const void* p, size_t n) {
        const BYTE* b = (const BYTE*)p;
        out.insert(out.end(), b, b + n);
    };
    append(&head, sizeof(head));
    append(&e471, sizeof(e471));
    append(&e472, sizeof(e472));
    append(ddr.data(), ddr.size());
    append(plug.data(), plug.size());
    UINT crc = CRC_32(out.data(), (UINT)out.size());
    append(&crc, sizeof(crc));

    FILE* f = fopen(argv[3], "wb");
    if (!f) { perror(argv[3]); return 1; }
    fwrite(out.data(), 1, out.size(), f);
    fclose(f);
    printf("Packed %s (%zu bytes, crc=0x%08x)\n", argv[3], out.size(), crc);
    return 0;
}
