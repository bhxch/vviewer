// C++ 运行时微量 shim：wasi-sdk 34 的 wasm32-wasip1 sysroot 不带 libc++/libc++abi 的
// 任何库文件（.a 仅 wasip2/3 有且无 PIC 变体）。<string> 对 char 特化的成员有无条件
// extern template 声明（_LIBCPP_STRING_*_EXTERN_TEMPLATE_LIST，旧 _LIBCPP_DISABLE_
// EXTERN_TEMPLATE 旋钮已移除）——scanner.o 的引用面被压成运行时 import，web-tree-sitter
// 白名单不认（stub 调用即 "resolved is not a function"）。
//
// wasm-ld PIC 铁律（正反两面实证）：preemptible（default 可见性）引用只被**强**定义
// 就地捕获；显式实例化定义恒发 weak（W，-D_LIBCPP_BUILDING_LIBRARY 亦不改变），
// -Wl,--export=<W 名> 也不捕获。故 basic_string 三成员以 asm 标签**强**符号直接实现。
//
// 布局（2026-12-01 探针实证：wasi-sdk 34 头 + node:wasi 实跑字节转储，本文件同级
// layout-probe.cc）——basic_string<char> 共 12 字节：
//   short（size ≤ 10）: char data[11] @0（NUL 在 data[size]）；u8 meta @11 =
//     (is_long<<7)|size；容量 10；
//   long（size ≥ 11）: char* data @0；u32 size @4；u32 cap|(1u<<31) @8；
//   is_long 判定统一取 meta@11 的 bit7（long 时 word2 的 bit31 落在同字节）。
// 容量记账自洽即可（scanner.o 内联路径只读 size/is_long/data；growth 策略内部一致，
// astro/vue 不触 reserve/compare 等其余 extern 抽走成员——实测 import 面恰为这三者）。
//
// 其余符号为 runtime 不供给（closure 亦无兜底）的直接补齐；__cxa_atexit no-op 是
// wasm 侧模块标准做法（模块永不卸载，析构注册无意义）。
//
// 扩展纪律（spec §2.3）：只增不删，每条增补须对应一次真实的 undefined-symbol 报错。
#include <cstddef>
#include <cstdlib>

// operator 族：lean/org/haskell-persistent（new Scanner / std::vector）所需。
void* operator new(std::size_t n) {
  void* p = malloc(n);
  if (!p) abort();
  return p;
}
void* operator new[](std::size_t n) {
  void* p = malloc(n);
  if (!p) abort();
  return p;
}
void operator delete(void* p) noexcept { free(p); }
void operator delete[](void* p) noexcept { free(p); }
void operator delete(void* p, std::size_t) noexcept { free(p); }
void operator delete[](void* p, std::size_t) noexcept { free(p); }

// astro 静态初始化路径（TAG_TYPES_BY_TAG_NAME 经 __wasm_call_ctors 执行，运行时加载侧
// 见导出即调）：ctor 注册析构需要这对，runtime 不供给。
extern "C" {
int __cxa_atexit(void (*)(void*), void*, void*) { return 0; }
void* __dso_handle = nullptr;
}

// astro/vue 的字符串运行时面（runtime 不供给、closure 无兜底的 C 函数）。
extern "C" {
wchar_t* wmemchr(const wchar_t* s, wchar_t c, std::size_t n) {
  for (std::size_t i = 0; i < n; ++i)
    if (s[i] == c) return const_cast<wchar_t*>(s + i);
  return nullptr;
}
int tolower(int c) {
  return (c >= 'A' && c <= 'Z') ? c - 'A' + 'a' : c;
}
}

// scanner.o 头内联展开（noeh 的 __throw_* 路径）引用的越界陷阱；5 语法实测均引用。
// 语义：不可恢复的内部契约破坏，fail-fast 即可，不格式化输出（避免 stdio import 面）。
namespace std {
inline namespace __2 {
void __libcpp_verbose_abort(const char*, ...) noexcept { abort(); }
} // namespace __2
} // namespace std

// ---- basic_string<char> 三成员：asm 标签强符号 + 布局直实现 ----
// 布局访问（wasm32：unsigned long/指针均 32 位；wasm 无对齐惩罚，直接宽读安全）。
namespace str_shim {

constexpr unsigned kShortCap = 10;         // __min_cap(11) - 1
constexpr unsigned long kLongFlag = 1ul << 31;

inline bool is_long(const unsigned char* b) { return (b[11] & 0x80) != 0; }
inline unsigned long size_of(const unsigned char* b) {
  return is_long(b) ? *reinterpret_cast<const unsigned long*>(b + 4) : (b[11] & 0x7fu);
}
inline char* data_of(unsigned char* b) {
  return is_long(b) ? *reinterpret_cast<char**>(b) : reinterpret_cast<char*>(b);
}

inline void to_long(unsigned char* b, char* data, unsigned long size, unsigned long cap) {
  *reinterpret_cast<char**>(b) = data;
  *reinterpret_cast<unsigned long*>(b + 4) = size;
  *reinterpret_cast<unsigned long*>(b + 8) = kLongFlag | cap;
}

} // namespace str_shim

extern "C" {

void shim_str_init_copy_ctor_external(void* self, const char* src, unsigned long n)
  __asm__("_ZNSt3__212basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEE25__init_copy_ctor_externalEPKcm");
void shim_str_init_copy_ctor_external(void* self, const char* src, unsigned long n) {
  using namespace str_shim;
  unsigned char* b = static_cast<unsigned char*>(self);
  if (n <= kShortCap) {
    for (unsigned long i = 0; i < n; ++i) b[i] = static_cast<unsigned char>(src[i]);
    b[n] = 0;
    b[11] = static_cast<unsigned char>(n);
    return;
  }
  unsigned long cap = (n + 1 + 7) & ~static_cast<unsigned long>(7);
  char* data = static_cast<char*>(malloc(cap + 1));
  if (!data) abort();
  for (unsigned long i = 0; i <= n; ++i) data[i] = src[i]; // 含 NUL（契约：src 可读 n+1 字节）
  to_long(b, data, n, cap);
}

unsigned long shim_str_copy(const void* self, char* dst, unsigned long n, unsigned long pos)
  __asm__("_ZNKSt3__212basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEE4copyEPcmm");
unsigned long shim_str_copy(const void* self, char* dst, unsigned long n, unsigned long pos) {
  using namespace str_shim;
  const unsigned char* b = static_cast<const unsigned char*>(self);
  const unsigned long sz = size_of(b);
  if (pos > sz) abort(); // 越界=不可恢复内部契约破坏（对齐头内 __throw_out_of_range 的 noeh 语义）
  unsigned long rlen = n < sz - pos ? n : sz - pos;
  const char* d = const_cast<const char*>(data_of(const_cast<unsigned char*>(b)));
  for (unsigned long i = 0; i < rlen; ++i) dst[i] = d[pos + i];
  return rlen;
}

void shim_str_push_back(void* self, char c)
  __asm__("_ZNSt3__212basic_stringIcNS_11char_traitsIcEENS_9allocatorIcEEE9push_backEc");
void shim_str_push_back(void* self, char c) {
  using namespace str_shim;
  unsigned char* b = static_cast<unsigned char*>(self);
  if (is_long(b)) {
    unsigned long size = *reinterpret_cast<unsigned long*>(b + 4);
    unsigned long cap = *reinterpret_cast<unsigned long*>(b + 8) & ~kLongFlag;
    if (size == cap) {
      unsigned long newcap = cap * 2;
      char* nd = static_cast<char*>(malloc(newcap + 1));
      if (!nd) abort();
      char* d = *reinterpret_cast<char**>(b);
      for (unsigned long i = 0; i < size; ++i) nd[i] = d[i];
      free(d);
      to_long(b, nd, size, newcap);
    }
  } else if ((b[11] & 0x7fu) == kShortCap) {
    unsigned long size = kShortCap;
    unsigned long newcap = 16;
    char* nd = static_cast<char*>(malloc(newcap + 1));
    if (!nd) abort();
    for (unsigned long i = 0; i < size; ++i) nd[i] = b[i];
    to_long(b, nd, size, newcap);
  }
  // 写入（short 时 b[11] 的 size 部分最后回写，避免 size==kShortCap 晋升前被覆盖）
  if (is_long(b)) {
    unsigned long size = *reinterpret_cast<unsigned long*>(b + 4);
    char* d = *reinterpret_cast<char**>(b);
    d[size] = c;
    d[size + 1] = 0;
    *reinterpret_cast<unsigned long*>(b + 4) = size + 1;
  } else {
    unsigned char size = static_cast<unsigned char>(b[11] & 0x7fu);
    b[size] = static_cast<unsigned char>(c);
    b[size + 1] = 0;
    b[11] = static_cast<unsigned char>(size + 1);
  }
}

} // extern "C"
