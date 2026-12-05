(module
  (memory (export "memory") 2)
  (func (export "crossings") (param $segs i32) (param $ids i32) (param $n i32) (result i32)
    (local $i i32) (local $j i32) (local $cnt i32)
    (local $pa i32) (local $pb i32) (local $ia i32) (local $ib i32)
    (local $ax1 f32) (local $ay1 f32) (local $ax2 f32) (local $ay2 f32)
    (local $bx1 f32) (local $by1 f32) (local $bx2 f32) (local $by2 f32)
    (local $d1 f32) (local $d2 f32) (local $d3 f32) (local $d4 f32)
    (local $id1 i32) (local $id2 i32)
    (block $done
      (loop $outer
        (br_if $done (i32.ge_s (local.get $i) (local.get $n)))
        (local.set $pa (i32.add (local.get $segs) (i32.shl (local.get $i) (i32.const 4))))
        (local.set $ia (i32.add (local.get $ids) (i32.shl (local.get $i) (i32.const 2))))
        (local.set $ax1 (f32.load (local.get $pa)))
        (local.set $ay1 (f32.load offset=4 (local.get $pa)))
        (local.set $ax2 (f32.load offset=8 (local.get $pa)))
        (local.set $ay2 (f32.load offset=12 (local.get $pa)))
        (local.set $id1 (i32.load (local.get $ia)))
        (local.set $j (i32.add (local.get $i) (i32.const 1)))
        (block $innerDone
          (loop $inner
            (br_if $innerDone (i32.ge_s (local.get $j) (local.get $n)))
            (local.set $pb (i32.add (local.get $segs) (i32.shl (local.get $j) (i32.const 4))))
            (local.set $ib (i32.add (local.get $ids) (i32.shl (local.get $j) (i32.const 2))))
            (local.set $id2 (i32.load (local.get $ib)))
            (if (i32.ne (local.get $id1) (local.get $id2))
              (then
                (local.set $bx1 (f32.load (local.get $pb)))
                (local.set $by1 (f32.load offset=4 (local.get $pb)))
                (local.set $bx2 (f32.load offset=8 (local.get $pb)))
                (local.set $by2 (f32.load offset=12 (local.get $pb)))
                (local.set $d1
                  (f32.sub
                    (f32.mul (f32.sub (local.get $ax2) (local.get $ax1)) (f32.sub (local.get $by1) (local.get $ay1)))
                    (f32.mul (f32.sub (local.get $ay2) (local.get $ay1)) (f32.sub (local.get $bx1) (local.get $ax1)))))
                (local.set $d2
                  (f32.sub
                    (f32.mul (f32.sub (local.get $ax2) (local.get $ax1)) (f32.sub (local.get $by2) (local.get $ay1)))
                    (f32.mul (f32.sub (local.get $ay2) (local.get $ay1)) (f32.sub (local.get $bx2) (local.get $ax1)))))
                (local.set $d3
                  (f32.sub
                    (f32.mul (f32.sub (local.get $bx2) (local.get $bx1)) (f32.sub (local.get $ay1) (local.get $by1)))
                    (f32.mul (f32.sub (local.get $by2) (local.get $by1)) (f32.sub (local.get $ax1) (local.get $bx1)))))
                (local.set $d4
                  (f32.sub
                    (f32.mul (f32.sub (local.get $bx2) (local.get $bx1)) (f32.sub (local.get $ay2) (local.get $by1)))
                    (f32.mul (f32.sub (local.get $by2) (local.get $by1)) (f32.sub (local.get $ax2) (local.get $bx1)))))
                (if
                  (i32.and
                    (i32.or
                      (i32.and (f32.gt (local.get $d1) (f32.const 0)) (f32.lt (local.get $d2) (f32.const 0)))
                      (i32.and (f32.lt (local.get $d1) (f32.const 0)) (f32.gt (local.get $d2) (f32.const 0))))
                    (i32.or
                      (i32.and (f32.gt (local.get $d3) (f32.const 0)) (f32.lt (local.get $d4) (f32.const 0)))
                      (i32.and (f32.lt (local.get $d3) (f32.const 0)) (f32.gt (local.get $d4) (f32.const 0)))))
                  (then (local.set $cnt (i32.add (local.get $cnt) (i32.const 1))))
                )
              )
            )
            (local.set $j (i32.add (local.get $j) (i32.const 1)))
            (br $inner)
          )
        )
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $outer)
      )
    )
    (local.get $cnt)
  )
)
