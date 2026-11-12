#!/usr/bin/env python3
# fix_v23_tests.py — v2.3 test fixes after the first battery run:
#  D. MZ6: '\n' inside an evj template literal is evaluated by node into a
#     real newline, breaking the renderer's parse — use fromCharCode(10).
#  E. MZ5: poll the archived status (up to 3s) instead of a single 500ms read.
import pathlib

BS = chr(92)

MZ5_NEW = """  // MZ5: archive hides the project + its task; toggle shows them; unarchive restores
  // (polls the status: the archive write can land a beat after the click;
  // the samples also record whether the projects array object was replaced)
  const mz5 = await evj(`(function(){
    var p = projects.find(function(x){ return x.name === 'پروژه تست میزیتو'; });
    var btn = document.querySelector('[data-mzparch="' + p.id + '"][data-arch="1"]');
    if (!btn) return JSON.stringify({found: false});
    btn.click();
    return new Promise(function(res){
      var samples = [];
      var i = 0;
      var iv = setInterval(function(){
        var p2 = projects.find(function(x){ return x.id === p.id; });
        samples.push({ms: i * 100, status: p2.status, sameObj: p2 === p, cards: document.querySelectorAll('#mzBoard .mz-card').length});
        i++;
        if (p2.status === 'archived' || i > 30) {
          clearInterval(iv);
          var boardHidden = document.querySelectorAll('#mzBoard .mz-card').length;
          var cb = document.getElementById('mzShowArchived');
          cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true }));
          setTimeout(function(){
            var boardShown = document.querySelectorAll('#mzBoard .mz-card').length;
            var badge = (document.getElementById('mzProjectList') || {}).textContent || '';
            var btn2 = document.querySelector('[data-mzparch="' + p.id + '"][data-arch="0"]');
            if (btn2) btn2.click();
            setTimeout(function(){
              var p3 = projects.find(function(x){ return x.id === p.id; });
              cb.checked = false; cb.dispatchEvent(new Event('change', { bubbles: true }));
              res(JSON.stringify({samples: samples, boardHidden: boardHidden, boardShown: boardShown, badge: badge.indexOf('بایگانی‌شده') >= 0, unarchived: p3.status}));
            }, 500);
          }, 400);
        }
      }, 100);
    });
  })()`);
  const mz5arch = mz5.samples && mz5.samples.length ? mz5.samples[mz5.samples.length - 1].status : '';
  check('MZ5 archive hides the project + its task (8 cards); toggle shows them with the archived badge (9); unarchive restores', mz5arch === 'archived' && mz5.boardHidden === 8 && mz5.boardShown === 9 && mz5.badge && mz5.unarchived === 'active', JSON.stringify(mz5));"""

def fix_mz6(path, n_bs):
    s = path.read_text(encoding='utf-8')
    old = "ta.value = ta.value + '" + BS * n_bs + "n" + "تست‌برچسب';"
    assert s.count(old) == 1, f'{path.name}: MZ6 anchor count {s.count(old)}'
    new = "ta.value = ta.value + String.fromCharCode(10) + 'تست‌برچسب';"
    path.write_text(s.replace(old, new), encoding='utf-8')
    print('  MZ6 fixed in', path.name)

def fix_mz5(path):
    s = path.read_text(encoding='utf-8')
    start_marker = "  // MZ5: archive hides the project + its task; toggle shows them; unarchive restores"
    start = s.find(start_marker)
    assert start >= 0, f'{path.name}: MZ5 start not found'
    end_marker = "JSON.stringify(mz5));"
    end = s.find(end_marker, start)
    assert end >= 0, f'{path.name}: MZ5 end not found'
    end += len(end_marker)
    s = s[:start] + MZ5_NEW + s[end:]
    path.write_text(s, encoding='utf-8')
    print('  MZ5 fixed in', path.name)

def main():
    d = pathlib.Path(__file__).parent.parent / 'driver'
    fix_mz6(d / 'check-v2.js', 1)
    fix_mz5(d / 'check-v2.js')
    fix_mz6(pathlib.Path(__file__).parent / 'apply_patch_v23_tests.py', 2)
    fix_mz5(pathlib.Path(__file__).parent / 'apply_patch_v23_tests.py')
    print('test fixes done')

if __name__ == '__main__':
    main()
