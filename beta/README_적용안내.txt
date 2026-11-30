양지누림 연차관리 v6.50.0-beta1 — 앱 설치 기능 적용 안내
==========================================================

[ 1. GitHub에 올릴 파일 ]  (베타 먼저: 저장소의 beta 폴더 안에 올립니다)
  beta/
   ├─ index.html              ← 교체
   ├─ manifest.webmanifest    ← 새 파일
   ├─ sw.js                   ← 새 파일
   └─ icons/                  ← 새 폴더 (안의 그림 5장 모두)
        icon-192.png, icon-512.png, icon-maskable-512.png, apple-touch-icon.png, favicon-32.png

  ※ 4가지가 모두 '같은 폴더'에 있어야 설치 기능이 동작합니다.
  ※ GitHub 웹에서 폴더째 올리기: 저장소 → beta 폴더 → Add file → Upload files → 파일·icons 폴더를 끌어다 놓기 → Commit changes

[ 2. 확인 ]  (올리고 2~3분 뒤)
  - PC 크롬/엣지: 베타 주소 접속 → 오른쪽 아래 '앱으로 설치하기' 카드 또는 주소창 오른쪽 설치 아이콘
  - 안드로이드 크롬: 화면 아래 카드 → [앱으로 설치하기] → '설치'
  - 아이폰 사파리: 화면 아래 카드 → [설치 방법 보기] → 공유 → 홈 화면에 추가
  - 설치한 앱으로 열면 안내 카드가 나오지 않으면 정상입니다.

[ 3. Firestore 보안 규칙 ]  (firestore.rules — 화면 파일과 별개, Firebase 콘솔에서 적용)
  ① 적용 전 필수 확인: Firebase 콘솔 → Firestore Database → 데이터 → users 컬렉션에
     'admin@ygnurim.com' 문서가 있고, 그 안의 role 값이 admin 인지 확인
     (없으면 규칙 적용 후 관리자도 데이터를 못 봅니다 → 적용하지 말고 알려 주세요)
  ② 현재 규칙 백업: Firestore Database → 규칙 탭 → 지금 내용을 전부 복사해 메모장에 저장
  ③ firestore.rules 내용을 붙여넣기 → [게시] 누르기 전에 '규칙 플레이그라운드'로 아래 4가지 시험
       - 위치 users/admin@ygnurim.com · 읽기(get) · 인증됨, 이메일 admin@ygnurim.com → 허용
       - 위치 users/yg1234@ygnurim.com · 읽기 · 인증됨, 이메일 yg1234@ygnurim.com → 허용
       - 위치 users/yg5678@ygnurim.com · 읽기 · 인증됨, 이메일 yg1234@ygnurim.com → 거부(남의 문서)
       - 위치 audit_logs/test · 읽기 · 인증됨, 이메일 yg1234@ygnurim.com → 거부
       (yg1234 · yg5678 자리는 실제 있는 직원 아이디로 바꿔 시험)
  ④ 이상 없으면 [게시]
  ⑤ 게시 후 관리자 로그인 → 대시보드·연차 관리, 직원 계정(테스트 yg9999) 로그인 → 휴가 등록이 되는지 확인
  ⑥ 문제가 생기면 ②에서 저장해 둔 예전 규칙을 다시 붙여넣고 [게시] (즉시 원상복구)

[ 4. 정식 반영 ]
  베타에서 며칠 확인 후, 같은 파일들을 저장소 맨 바깥(정식 주소) 폴더에도 똑같이 올립니다.
  (정식 승격 시에는 index.html 의 버전 표기만 stable 로 바꿔 드립니다)
