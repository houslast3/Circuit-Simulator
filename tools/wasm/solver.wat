;; CircuitoLab — solver linear (eliminação gaussiana com pivô parcial) em WebAssembly.
;; solve(aPtr, bPtr, n): A é n×n f64 row-major; b é f64[n]; a solução é gravada em b.
;; Compilado para js/accel.js pelo script tools/wasm/build.js (wabt). Sem dependências em runtime.
(module
  (memory (export "memory") 16 4096)
  (func (export "solve") (param $a i32) (param $b i32) (param $n i32) (result i32)
    (local $col i32) (local $r i32) (local $c i32)
    (local $piv i32) (local $best f64) (local $v f64) (local $pv f64)
    (local $f f64) (local $sum f64)
    (local $rowOff i32) (local $colOff i32) (local $addrR i32) (local $addrC i32)
    (local $tmp f64)

    (local.set $col (i32.const 0))
    (block $exitCols
      (loop $cols
        (br_if $exitCols (i32.ge_s (local.get $col) (local.get $n)))
        (local.set $colOff (i32.mul (local.get $col) (local.get $n)))
        (local.set $piv (local.get $col))
        (local.set $best
          (f64.abs (f64.load (i32.add (local.get $a) (i32.mul (i32.add (local.get $colOff) (local.get $col)) (i32.const 8))))))
        (local.set $r (i32.add (local.get $col) (i32.const 1)))
        (block $exitRows
          (loop $rows
            (br_if $exitRows (i32.ge_s (local.get $r) (local.get $n)))
            (local.set $rowOff (i32.mul (local.get $r) (local.get $n)))
            (local.set $v
              (f64.abs (f64.load (i32.add (local.get $a) (i32.mul (i32.add (local.get $rowOff) (local.get $col)) (i32.const 8))))))
            (if (f64.gt (local.get $v) (local.get $best))
              (then
                (local.set $best (local.get $v))
                (local.set $piv (local.get $r))))
            (local.set $r (i32.add (local.get $r) (i32.const 1)))
            (br $rows)))
        (if (f64.lt (local.get $best) (f64.const 1e-18))
          (then
            (local.set $col (i32.add (local.get $col) (i32.const 1)))
            (br $cols)))
        (if (i32.ne (local.get $piv) (local.get $col))
          (then
            (local.set $c (i32.const 0))
            (block $exitSwap
              (loop $swap
                (br_if $exitSwap (i32.ge_s (local.get $c) (local.get $n)))
                (local.set $addrR (i32.add (local.get $a)
                  (i32.mul (i32.add (i32.mul (local.get $piv) (local.get $n)) (local.get $c)) (i32.const 8))))
                (local.set $addrC (i32.add (local.get $a)
                  (i32.mul (i32.add (local.get $colOff) (local.get $c)) (i32.const 8))))
                (local.set $tmp (f64.load (local.get $addrR)))
                (f64.store (local.get $addrR) (f64.load (local.get $addrC)))
                (f64.store (local.get $addrC) (local.get $tmp))
                (local.set $c (i32.add (local.get $c) (i32.const 1)))
                (br $swap)))
            (local.set $tmp (f64.load (i32.add (local.get $b) (i32.mul (local.get $piv) (i32.const 8)))))
            (f64.store (i32.add (local.get $b) (i32.mul (local.get $piv) (i32.const 8)))
              (f64.load (i32.add (local.get $b) (i32.mul (local.get $col) (i32.const 8)))))
            (f64.store (i32.add (local.get $b) (i32.mul (local.get $col) (i32.const 8))) (local.get $tmp))))
        (local.set $pv
          (f64.load (i32.add (local.get $a) (i32.mul (i32.add (local.get $colOff) (local.get $col)) (i32.const 8)))))
        (local.set $r (i32.add (local.get $col) (i32.const 1)))
        (block $exitElim
          (loop $elim
            (br_if $exitElim (i32.ge_s (local.get $r) (local.get $n)))
            (local.set $rowOff (i32.mul (local.get $r) (local.get $n)))
            (local.set $f (f64.div
              (f64.load (i32.add (local.get $a) (i32.mul (i32.add (local.get $rowOff) (local.get $col)) (i32.const 8))))
              (local.get $pv)))
            (if (f64.ne (local.get $f) (f64.const 0))
              (then
                (local.set $c (local.get $col))
                (block $exitC
                  (loop $inner
                    (br_if $exitC (i32.ge_s (local.get $c) (local.get $n)))
                    (local.set $addrR (i32.add (local.get $a)
                      (i32.mul (i32.add (local.get $rowOff) (local.get $c)) (i32.const 8))))
                    (local.set $addrC (i32.add (local.get $a)
                      (i32.mul (i32.add (local.get $colOff) (local.get $c)) (i32.const 8))))
                    (f64.store (local.get $addrR)
                      (f64.sub (f64.load (local.get $addrR))
                        (f64.mul (local.get $f) (f64.load (local.get $addrC)))))
                    (local.set $c (i32.add (local.get $c) (i32.const 1)))
                    (br $inner)))
                (f64.store (i32.add (local.get $b) (i32.mul (local.get $r) (i32.const 8)))
                  (f64.sub
                    (f64.load (i32.add (local.get $b) (i32.mul (local.get $r) (i32.const 8))))
                    (f64.mul (local.get $f)
                      (f64.load (i32.add (local.get $b) (i32.mul (local.get $col) (i32.const 8)))))))))
            (local.set $r (i32.add (local.get $r) (i32.const 1)))
            (br $elim)))
        (local.set $col (i32.add (local.get $col) (i32.const 1)))
        (br $cols)))
    (local.set $r (i32.sub (local.get $n) (i32.const 1)))
    (block $exitBack
      (loop $back
        (br_if $exitBack (i32.lt_s (local.get $r) (i32.const 0)))
        (local.set $rowOff (i32.mul (local.get $r) (local.get $n)))
        (local.set $sum (f64.load (i32.add (local.get $b) (i32.mul (local.get $r) (i32.const 8)))))
        (local.set $c (i32.add (local.get $r) (i32.const 1)))
        (block $exitSum
          (loop $sumLoop
            (br_if $exitSum (i32.ge_s (local.get $c) (local.get $n)))
            (local.set $sum
              (f64.sub (local.get $sum)
                (f64.mul
                  (f64.load (i32.add (local.get $a) (i32.mul (i32.add (local.get $rowOff) (local.get $c)) (i32.const 8))))
                  (f64.load (i32.add (local.get $b) (i32.mul (local.get $c) (i32.const 8)))))))
            (local.set $c (i32.add (local.get $c) (i32.const 1)))
            (br $sumLoop)))
        (local.set $pv (f64.load (i32.add (local.get $a) (i32.mul (i32.add (local.get $rowOff) (local.get $r)) (i32.const 8)))))
        (if (f64.gt (f64.abs (local.get $pv)) (f64.const 1e-18))
          (then
            (f64.store (i32.add (local.get $b) (i32.mul (local.get $r) (i32.const 8)))
              (f64.div (local.get $sum) (local.get $pv))))
          (else
            (f64.store (i32.add (local.get $b) (i32.mul (local.get $r) (i32.const 8))) (f64.const 0))))
        (local.set $r (i32.sub (local.get $r) (i32.const 1)))
        (br $back)))
    (i32.const 1)))
