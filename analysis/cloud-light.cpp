// Bake optical quantities, not sky colours. From the repository root:
// clang++ -std=c++17 -O3 analysis/cloud-light.cpp -o /tmp/cloud-light
// /tmp/cloud-light /tmp/cloud.pam
// cwebp -q 96 -sharp_yuv /tmp/cloud.pam -o assets/terrain/cloud-light.webp
// cwebp -q 92 -sharp_yuv -resize 2048 512 /tmp/cloud.pam -o assets/terrain/cloud-light.mobile.webp
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <random>
#include <thread>
#include <vector>

namespace {
constexpr int width = 4096, height = 1024, size = 128;
constexpr float pi = 3.14159265359f;
float field[size][size][size];
unsigned char pixels[height][width][3];
std::atomic<int> row{0};
struct V {
    float x,y,z;
    V operator+(V v) const { return {x+v.x,y+v.y,z+v.z}; }
    V operator*(float a) const { return {x*a,y*a,z*a}; }
};

float fade(float v) {
    v = std::clamp(v,0.f,1.f);
    return v*v*(3.f-2.f*v);
}
float mix(float a,float b,float t) { return a+(b-a)*t; }
float noise(V p) {
    int x=floorf(p.x), y=floorf(p.y), z=floorf(p.z);
    float u=fade(p.x-x), v=fade(p.y-y), w=fade(p.z-z);
    auto slice = [&](int k) {
        auto line = [&](int j) {
            auto &r = field[k&127][j&127];
            return mix(r[x&127],r[(x+1)&127],u);
        };
        return mix(line(y),line(y+1),v);
    };
    return mix(slice(z),slice(z+1),w);
}

// Kilometres. A broad base with isolated rising towers, then erosion on
// successively smaller scales. The light probes need fewer octaves.
float cloud(V p, bool fine) {
    float h = p.y-1.17f;
    if (h < 0 || h>1.85f) return 0;
    V q = {p.x+.21f*h,p.y*.82f,p.z};
    float base = .58f*noise(q*.69f)+.42f*noise(q*1.72f);
    float d = base-.584f - .198f*h - .16f*(1-fade(h*6));
    if (d < -.15f) return 0;
    d += .22f*(noise(q*3.91f)-.48f)+.105f*(noise(q*8.5f)-.5f);
    if (fine) d += .063f*(noise(q*19.1f)-.5f)+.034f*(noise(q*41.f)-.5f)+.02f*(noise(q*96.f)-.5f);
    return fade(d*8.f)*fade(h*20);
}

void render() {
    const V sun{.74f,.673f,0};
    for (int j; (j=row++)<height;) {
        float elev = (height-j-.5f)*(.5f*pi/height);
        float slope=sinf(elev), radius=cosf(elev);
        for (int i=0; i<width; i++) {
            float angle = (i+.5f)*2*pi/width;
            V eye{radius*cosf(angle),slope,radius*sinf(angle)};
            float trans=1, direct=0, ambient=0;
            float step = .018f/std::max(.28f,slope);
            for (float t=1.17f/slope; t<std::min(3.02f/slope,39.f) && trans>.003f; t+=step) {
                V p = eye*t;
                float density=cloud(p,true);
                if (density<=0) continue;
                float shadow=0;
                for (float s=.022f; s<1.6f; s*=1.94f)
                    shadow += cloud(p+sun*s,false)*s*.75f;
                float weight=trans*(1-expf(-density*step*16));
                direct += weight*(.74f*expf(-shadow*12)+.26f*expf(-shadow*2));
                ambient += weight*fade((p.y-1.14f)*.94f);
                trans -= weight;
            }
            // Store premultiplied light so mipmaps preserve the edges.
            auto &rgb=pixels[j][i];
            rgb[0]=std::round(255*(1-trans));
            rgb[1]=std::round(255*direct);
            rgb[2]=std::round(255*ambient);
        }
    }
}
}

int main(int argc, char** argv) {
    if(argc!=2) return 1;
    std::mt19937 rng(1847);
    for(auto &plane:field) for(auto &line:plane) for(auto &v:line) v=rng()/4294967296.f;
    std::vector<std::thread> workers;
    for(unsigned i=0; i<std::max(1u,std::thread::hardware_concurrency()); i++) workers.emplace_back(render);
    for(auto &worker:workers) worker.join();
    FILE *out=fopen(argv[1],"wb");
    if(!out) return 1;
    fprintf(out,"P7\nWIDTH %d\nHEIGHT %d\nDEPTH 3\nMAXVAL 255\nTUPLTYPE RGB\nENDHDR\n",width,height);
    bool ok=fwrite(pixels,1,sizeof(pixels),out)==sizeof(pixels);
    return fclose(out) || !ok;
}
