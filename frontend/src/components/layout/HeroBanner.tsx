type HeroBannerProps = {
  canUpload: boolean;
};

function HeroBanner({ canUpload }: HeroBannerProps) {
  return (
    <section className="relative mx-10 mb-4 h-[380px] shrink-0 overflow-hidden rounded-2xl bg-gradient-to-br from-[#2a2a33] via-[#383843] to-[#4a4a58] max-md:mx-4 max-md:h-[260px]" aria-labelledby="hero-title">
      <div aria-hidden="true" className="absolute -left-20 -top-32 h-96 w-96 rounded-full bg-white/[0.06] blur-3xl" />
      <div aria-hidden="true" className="absolute -bottom-40 -right-8 h-[28rem] w-[28rem] rounded-full bg-white/[0.07] blur-3xl" />
      <div aria-hidden="true" className="absolute inset-0 bg-black/45" />

      <div className="relative z-10 flex h-full flex-col items-center justify-center gap-5 px-6 text-center text-white">
        <h2 id="hero-title" className="max-w-4xl text-balance font-serif text-4xl leading-tight md:text-6xl">
          Lưu trữ tài liệu an toàn, gọn gàng
        </h2>
        <p className="max-w-2xl text-base text-white/80">
          Sắp xếp mọi tài liệu của bạn an toàn, ngăn nắp và dễ tìm khi cần.
        </p>
        <button
          type="button"
          onClick={() => document.getElementById("docvault-upload-input")?.click()}
          disabled={!canUpload}
          className="btn-pill-light inline-flex items-center gap-2 whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50"
          aria-label="Tải tài liệu lên"
          title="Tải tài liệu lên"
        >
          <i className="ti ti-upload text-base" />
          Tải tài liệu lên
        </button>
      </div>
    </section>
  );
}

export default HeroBanner;
