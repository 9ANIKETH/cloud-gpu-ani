// CUDA verification kernel for Lucas GPU Cloud.
// Build inside the runtime image: nvcc -O2 -arch=native vector_add.cu -o vector_add
// The program fails loudly if the GPU cannot allocate memory or results mismatch.

#include <cstdio>
#include <cstdlib>
#include <cmath>
#include <cuda_runtime.h>

#define CUDA_CHECK(call)                                                     \
    do {                                                                     \
        cudaError_t err = (call);                                            \
        if (err != cudaSuccess) {                                            \
            std::fprintf(stderr, "CUDA error %s at %s:%d\n",                 \
                         cudaGetErrorString(err), __FILE__, __LINE__);        \
            std::exit(1);                                                    \
        }                                                                    \
    } while (0)

__global__ void vector_add(const float* a, const float* b, float* c, int n) {
    int i = blockIdx.x * blockDim.x + threadIdx.x;
    if (i < n) c[i] = a[i] + b[i];
}

int main() {
    int device = 0;
    cudaDeviceProp props{};
    CUDA_CHECK(cudaGetDeviceProperties(&props, device));
    std::printf("GPU: %s\n", props.name);
    std::printf("Compute capability: %d.%d\n", props.major, props.minor);
    std::printf("Total VRAM: %.0f MB\n", props.totalGlobalMem / (1024.0 * 1024.0));
    std::printf("Multiprocessors: %d\n", props.multiProcessorCount);

    const int n = 1 << 22;             // 4M floats = 16 MB per array
    const size_t bytes = n * sizeof(float);
    std::printf("Allocating three arrays of %.1f MB\n", bytes / (1024.0 * 1024.0));

    float* h_a = static_cast<float*>(std::malloc(bytes));
    float* h_b = static_cast<float*>(std::malloc(bytes));
    float* h_c = static_cast<float*>(std::malloc(bytes));
    if (!h_a || !h_b || !h_c) { std::fprintf(stderr, "Host allocation failed\n"); return 1; }
    for (int i = 0; i < n; ++i) { h_a[i] = 1.0f; h_b[i] = 2.0f; }

    float *d_a, *d_b, *d_c;
    CUDA_CHECK(cudaMalloc(&d_a, bytes));
    CUDA_CHECK(cudaMalloc(&d_b, bytes));
    CUDA_CHECK(cudaMalloc(&d_c, bytes));
    CUDA_CHECK(cudaMemcpy(d_a, h_a, bytes, cudaMemcpyHostToDevice));
    CUDA_CHECK(cudaMemcpy(d_b, h_b, bytes, cudaMemcpyHostToDevice));

    const int threads = 256;
    const int blocks = (n + threads - 1) / threads;
    vector_add<<<blocks, threads>>>(d_a, d_b, d_c, n);
    CUDA_CHECK(cudaGetLastError());
    CUDA_CHECK(cudaDeviceSynchronize());

    CUDA_CHECK(cudaMemcpy(h_c, d_c, bytes, cudaMemcpyDeviceToHost));
    for (int i = 0; i < n; ++i) {
        if (std::fabs(h_c[i] - 3.0f) > 1e-5f) {
            std::fprintf(stderr, "Mismatch at %d: %f\n", i, h_c[i]);
            return 1;
        }
    }
    std::printf("OK: vector_add verified %d elements\n", n);

    CUDA_CHECK(cudaFree(d_a));
    CUDA_CHECK(cudaFree(d_b));
    CUDA_CHECK(cudaFree(d_c));
    std::free(h_a); std::free(h_b); std::free(h_c);
    return 0;
}
