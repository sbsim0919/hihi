# \# PRD: 한구절 묵상 \& 365 성경통독 웹 앱 (PWA)

# 

# \## 1. UI/UX \& Theme Spec

# \- \*\*Color Theme:\*\* 아이보리/미색 톤 라이트 모드(`#FAF8F5` 배경, `#2C2A29` 텍스트) + 다크 모드 토글 지원.

# \- \*\*Typography Control:\*\* 상단 고정 바에 글씨 크기 4단계 조절 버튼 배치 (`sm` / `base` / `lg` / `xl`), 설정값은 `ui\_prefs\_v1`에 저장.

# \- \*\*Navigation:\*\* 모바일 하단 고정 탭 3개 (`오늘의 묵상` | `365 성경통독` | `내 묵상노트`).

# 

# \## 2. Data Schema (JSON \& LocalStorage)

# \### A. 큐티 데이터 (`qt\_data.json` / `qt\_records\_v1`)

# \- \*\*평일 구조:\*\* `date`, `title`, `passage\_ref`, `key\_verse`, `transcription` (필사 입력), `fill\_in\_blank` (빈칸 퀴즈), `meditation\_guide`, `my\_note` (사용자 묵상노트), `heart\_prayer` (심정이 통하는 기도), `church\_prayer` (교회를 위한 기도제목)

# \- \*\*주일 예외 구조 (`is\_sunday: true`):\*\* 위 항목 대신 \*\*주일 가정예배 형식\*\* 템플릿으로 자동 분기 렌더링.

# 

# \### B. 365 통독 데이터 (`bible\_krv\_1961.json` / `bible\_progress\_v1`)

# \- \*\*본문 소스:\*\* 개역한글(1961) 공개 JSON.

# \- \*\*진행 상태:\*\* `{ "day\_001": { "completed": true, "completed\_at": "YYYY-MM-DD" } }` 형태로 체크 상태 및 전체 달성률(%) 계산.

# 

# \## 3. Phased Roadmap (구현 순서)

# \- \*\*Phase 1 (핵심 뷰어 \& 로컬 저장):\*\*

# &#x20; 1. 상단 글씨 크기/다크모드 조절 바 + 하단 3탭 레이아웃 구축

# &#x20; 2. `2026.11/12` 큐티 데이터 렌더링 (평일/주일 가정예배 분기 포함)

# &#x20; 3. 한 구절 필사 입력, 빈칸 채우기 인터랙션, 묵상노트 `localStorage` 자동 저장

# \- \*\*Phase 2 (365 성경통독 \& 달력/진행률):\*\*

# &#x20; 1. 365일 일차별 개역한글 본문 뷰어 및 완독 체크 토글

# &#x20; 2. 전체 통독 진도율 프로그레스 바 및 월별 묵상·통독 스탬프 달력 뷰

# \- \*\*Phase 3 (PWA 패키징 \& 백업):\*\*

# &#x20; 1. 홈 화면 추가(`manifest.json`) 및 오프라인 캐싱 적용

# &#x20; 2. `localStorage` 데이터 JSON 내보내기/불러오기(기기 변경 대비 백업) 기능

