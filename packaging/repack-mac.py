"""Put new app contents into an already built Mac Grabbit, without the Neutralinojs download.

    python repack-mac.py <old Mach-O> <resources.neu> <new Mach-O>

The program keeps its contents in a segment of its own (__POSTJECT), followed only by
__LINKEDIT. The new contents replace the old ones; __LINKEDIT and everything that points
into it move by whole pages. Works on both slices (Intel and Apple Silicon).
The result must be signed again: rcodesign sign Grabbit.app
"""
import struct
import sys

PAGE = {0x1000007: 4096, 0x100000C: 16384}
SEGMENT, SYMTAB, DYSYMTAB = 0x19, 0x2, 0xB
# code signature, split info, function starts, data in code, dylib code sign, optimization hints, export trie, fixups
LINKEDIT_DATA = {0x1D, 0x1E, 0x26, 0x29, 0x2B, 0x2E, 0x80000033, 0x80000034}
# commands that hold no file offset, or one that does not move
FIXED = {0xC, 0xE, 0x1B, 0x2A, 0x32, 0x24, 0x80000028, 0x8000001C, 0x80000018, 0x8000001F}


def repack(b, page, data):
    b = bytearray(b)
    ncmds = struct.unpack_from('<I', b, 16)[0]
    cmds, q = [], 32
    for _ in range(ncmds):
        c, size = struct.unpack_from('<II', b, q)
        cmds.append((c, q))
        q += size
    segs = {bytes(b[o + 8:o + 24]).rstrip(b'\0').decode(): o for c, o in cmds if c == SEGMENT}
    assert list(segs)[-2:] == ['__POSTJECT', '__LINKEDIT'], list(segs)
    pj, le = segs['__POSTJECT'], segs['__LINKEDIT']
    start = struct.unpack_from('<Q', b, pj + 40)[0]
    le_vm, _, le_off, le_size = struct.unpack_from('<4Q', b, le + 24)
    room = -(-len(data) // page) * page
    delta = start + room - le_off
    assert delta % page == 0 and le_off + le_size <= len(b)

    struct.pack_into('<Q', b, pj + 32, room)               # segment: memory size, file size
    struct.pack_into('<Q', b, pj + 48, len(data))
    struct.pack_into('<Q', b, pj + 72 + 40, len(data))     # its one section: size
    struct.pack_into('<Q', b, le + 24, le_vm + delta)
    struct.pack_into('<Q', b, le + 40, le_off + delta)

    def move(at):
        v = struct.unpack_from('<I', b, at)[0]
        if v:
            assert v >= le_off
            struct.pack_into('<I', b, at, v + delta)

    for c, o in cmds:
        if c in LINKEDIT_DATA:
            move(o + 8)
        elif c == SYMTAB:
            move(o + 8), move(o + 16)
        elif c == DYSYMTAB:
            for i in (6, 8, 10, 12, 14, 16):
                move(o + 8 + 4 * i)
        elif c != SEGMENT and c not in FIXED:
            raise SystemExit(f'unknown load command {c:#x}: check it before shipping')
    return bytes(b[:start]) + data + bytes(room - len(data)) + bytes(b[le_off:le_off + le_size])


def main(old, contents, new):
    d, data = open(old, 'rb').read(), open(contents, 'rb').read()
    magic, n = struct.unpack_from('>II', d)
    assert magic == 0xCAFEBABE, 'expected a universal program'
    head, body = bytearray(struct.pack('>II', magic, n)), b''
    at = 16384
    for i in range(n):
        cpu, sub, off, size, align = struct.unpack_from('>5I', d, 8 + 20 * i)
        s = repack(d[off:off + size], PAGE[cpu], data)
        head += struct.pack('>5I', cpu, sub, at, len(s), align)
        s += bytes(-len(s) % 16384) if i < n - 1 else b''
        body += s
        at += len(s)
    open(new, 'wb').write(bytes(head).ljust(16384, b'\0') + body)


main(*sys.argv[1:])
