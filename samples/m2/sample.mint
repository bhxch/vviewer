# M2 样例：清单外语言载体。mint 在 languages.json 在册（.mint 扩展名 → 检测 mint），
# 但其 grammar 仓不在 grammar-builder build-list——任何自建盘面（CI 最小集 / lite /
# 全量 296）恒无 mint wasm → 引擎无 grammar → 自动降级 hljs 整文件，覆盖降级链的
# 真实路径。内容沿用原 sample.pl 的 perl 脚本：hljs 兜底按内容 auto 采样检测着色，
# 与载体扩展名解耦（hljs 不识 mint 语言名）。
use strict;
use warnings;

my %counts;
open my $fh, '<', $ARGV[0] or die "cannot open $ARGV[0]: $!";
while (my $line = <$fh>) {
    for my $word (split /\s+/, lc $line) {
        $counts{$word}++;
    }
}
close $fh;

for my $word (sort { $counts{$b} <=> $counts{$a} } keys %counts) {
    printf "%-20s %d\n", $word, $counts{$word};
}
